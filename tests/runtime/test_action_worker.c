#include "ts_action_manager.h"
#include "esp_attr.h"
#define TS_CALLOC_PSRAM calloc
typedef unsigned UBaseType_t;
typedef void *QueueHandle_t;
#include "worker_types.inc"

static action_manager_ctx_t *s_ctx;
static void action_executor_task(void *unused);
static pthread_mutex_t queue_mutex = PTHREAD_MUTEX_INITIALIZER;
static ts_action_queue_entry_t fifo[TS_ACTION_QUEUE_SIZE];
static unsigned front, count;
static atomic_int timeouts, waiting, created, deleted, executed, completed;
static atomic_bool hold_exit, hold_entry, hold_creator, creator_started;
static atomic_uint seen, producers, leases;
static atomic_bool hold_receive;
static unsigned callbacks;

static QueueHandle_t xQueueCreate(unsigned depth, size_t size) {
    assert(depth == 16 && depth == TS_ACTION_QUEUE_SIZE && size == sizeof(*fifo));
    assert(!count);
    return fifo;
}
static void vQueueDelete(QueueHandle_t q) { assert(q == fifo && !count); }
static unsigned uxQueueMessagesWaiting(QueueHandle_t q) {
    pthread_mutex_lock(&queue_mutex);
    unsigned n = count;
    pthread_mutex_unlock(&queue_mutex);
    return n;
}
static int xQueueSend(QueueHandle_t q, const void *p, unsigned timeout) {
    pthread_mutex_lock(&queue_mutex);
    bool ok = count < TS_ACTION_QUEUE_SIZE;
    if (ok) fifo[(front + count++) % TS_ACTION_QUEUE_SIZE] = *(const ts_action_queue_entry_t *)p;
    pthread_mutex_unlock(&queue_mutex);
    return ok;
}
static int xQueueReceive(QueueHandle_t q, void *p, unsigned timeout) {
    if (timeout) { assert(timeout == 1000); ++waiting; }
    if (timeout) WAIT_UNTIL((timeouts || uxQueueMessagesWaiting(q)) && !hold_receive);
    pthread_mutex_lock(&queue_mutex);
    bool ok = count != 0;
    if (ok) { *(ts_action_queue_entry_t *)p = fifo[front++ % TS_ACTION_QUEUE_SIZE]; --count; }
    else if (timeout) assert(--timeouts >= 0);
    pthread_mutex_unlock(&queue_mutex);
    return ok;
}
static int start_worker(void (*fn)(void *), const char *name, unsigned stack,
                        void *arg, unsigned priority, TaskHandle_t *out) {
    assert(fn == action_executor_task && !strcmp(name, "action_exec"));
    assert(stack == 15104 && priority == 5 && !arg);
    int ok = xTaskCreate(fn, name, stack, arg, priority, out);
    if (ok) {
        ++created;
        creator_started = true;
        WAIT_UNTIL(!hold_creator);
    }
    return ok;
}
static void exit_worker(TaskHandle_t task) {
    ++deleted;
    WAIT_UNTIL(!hold_exit);
    vTaskDelete(task);
}
void ts_ssh_binding_lock(void) {}
void ts_ssh_binding_unlock(void) {}
void ts_action_snapshot_retain(const ts_auto_action_t *a) { if (a->runtime_binding) ++leases; }
void ts_action_snapshot_release(ts_auto_action_t *a) { if (a->runtime_binding) assert(leases-- > 0); }
esp_err_t ts_action_snapshot(const ts_auto_action_t *a, ts_auto_action_t *b) { *b = *a; return ESP_OK; }
bool ts_ssh_service_complete_operation(const char *id, uint32_t op, esp_err_t err) {
    assert(op == 11 && err == ESP_OK); ++completed; return true;
}
static esp_err_t execute_entry(const ts_action_queue_entry_t *e, ts_action_result_t *r) {
    unsigned bit = 1u << e->action.delay_ms;
    assert(!(atomic_fetch_or(&seen, bit) & bit));
    ++executed;
    WAIT_UNTIL(!hold_entry);
    assert(!r->output[0] && r->status == TS_ACTION_STATUS_PENDING);
    assert(!r->reason && !r->exit_code && !r->timestamp);
    r->reason = "previous"; r->exit_code = 7; r->timestamp = 123;
    r->status = TS_ACTION_STATUS_SUCCESS;
    strcpy(r->output, "accepted");
    return ESP_OK;
}

#define xTaskCreate start_worker
#define vTaskDelete exit_worker
#include "worker.inc"

static bool idle(void) {
    xSemaphoreTake(s_ctx->stats_mutex, portMAX_DELAY);
    bool result = !s_ctx->pending && !s_ctx->direct_pending;
    xSemaphoreGive(s_ctx->stats_mutex);
    return result;
}
static void *submit(void *number) {
    ts_auto_action_t a = {.delay_ms=(uintptr_t)number};
    ++producers;
    assert(ts_action_queue(&a, NULL, NULL, 1) == ESP_OK);
    return NULL;
}
static void advance(unsigned polls) {
    int before = waiting;
    timeouts = polls;
    WAIT_UNTIL(waiting == before + (int)polls);
}
/* Fill the same FIFO used by the lifecycle tests. The callback can reuse the
 * popped slot without altering the action or result that it is still reading. */
static void refill(const ts_auto_action_t *a, const ts_action_result_t *r, void *arg) {
    assert(a->delay_ms == callbacks && !strcmp(r->output, "accepted"));
    if (!callbacks++) {
        ts_auto_action_t more = *a;
        more.delay_ms = TS_ACTION_QUEUE_SIZE;
        assert(ts_action_queue(&more, refill, NULL, 1) == ESP_OK);
        assert(uxQueueMessagesWaiting(fifo) == TS_ACTION_QUEUE_SIZE);
        assert(a->delay_ms == 0 && !strcmp(r->output, "accepted"));
    }
}
static void full_queue(void) {
    ts_auto_action_t a = {.runtime_snapshot=true, .runtime_binding=(void *)3};
    hold_receive = true;
    assert(ts_action_manager_init() == ESP_OK);
    for (a.delay_ms=0; a.delay_ms<TS_ACTION_QUEUE_SIZE; ++a.delay_ms)
        assert(ts_action_queue(&a, refill, NULL, 1) == ESP_OK);
    assert(ts_action_queue(&a, refill, NULL, 1) == ESP_ERR_NO_MEM);
    assert(leases == TS_ACTION_QUEUE_SIZE && s_ctx->pending == TS_ACTION_QUEUE_SIZE);
    hold_receive = false;
    WAIT_UNTIL(idle());
    assert(callbacks == TS_ACTION_QUEUE_SIZE+1 && !leases && !uxQueueMessagesWaiting(fifo));
    assert(s_ctx->stats.total_success == callbacks);
    /* Park a final queued item across deinit. Shutdown must wait for it. */
    hold_receive = true;
    a.delay_ms = 18;
    assert(ts_action_queue(&a, NULL, NULL, 1) == ESP_OK);
    assert(ts_action_manager_deinit() == ESP_ERR_TIMEOUT && s_ctx->running);
    hold_receive = false;
    WAIT_UNTIL(idle());
    assert((seen & (1u<<18)) && !leases);
    assert(ts_action_manager_deinit() == ESP_ERR_INVALID_STATE);
    timeouts = 1;
    WAIT_UNTIL(deleted == 1);
    assert(ts_action_manager_deinit() == ESP_OK);
    join_tasks();
}
static void run_cycle(void) {
    timeouts = waiting = created = deleted = executed = completed = 0;
    producers = seen = 0;
    ts_auto_action_t a = {.delay_ms=20};
    ts_action_result_t r = {0};
    const char *reason = NULL;
    fail_next_create = true;
    assert(ts_action_manager_init() == ESP_ERR_NO_MEM && !s_ctx);
    assert(ts_action_manager_init() == ESP_OK);
    WAIT_UNTIL(waiting == 1);
    /* Already admitted but no queue item yet, for both producer types. */
    assert(action_admit() == ESP_OK);
    advance(ACTION_IDLE_POLLS);
    assert(!deleted && s_ctx->pending == 2);
    action_finished(); action_finished();
    reason = NULL;
    assert(direct_service_admit(&reason) == ESP_OK);
    advance(ACTION_IDLE_POLLS);
    assert(!deleted && s_ctx->direct_pending == 2);
    direct_service_finished(); direct_service_finished();
    advance(ACTION_IDLE_POLLS - 1);
    assert(!deleted);
    hold_exit = true;
    timeouts = 1;
    WAIT_UNTIL(deleted == 1);
    assert(idle() && !s_ctx->executor_task);
    /* Fail before publication. No leased item, semaphore or reservation. */
    fail_next_create = true;
    assert(ts_action_queue(&a, NULL, NULL, 1) == ESP_ERR_NO_MEM);
    fail_next_create = true;
    assert(direct_service_admit(&reason) == ESP_ERR_NO_MEM && !strcmp(reason, "out_of_memory"));
    assert(!executed && !count && idle() && !s_ctx->executor_task);
    assert(ts_action_manager_quiesce() == ESP_OK);
    assert(ts_action_queue(&a, NULL, NULL, 1) == ESP_ERR_INVALID_STATE);
    assert(ts_action_manager_resume() == ESP_OK);
    /* The old task has relinquished the slot but has not self-deleted.
     * Schedule its successor before xTaskCreate returns to the first producer. */
    pthread_t senders[TS_ACTION_QUEUE_SIZE];
    int old_waits = waiting;
    hold_creator = hold_entry = true; creator_started = false;
    for (uintptr_t i=0; i<TS_ACTION_QUEUE_SIZE; ++i)
        assert(!pthread_create(&senders[i], NULL, submit, (void *)i));
    WAIT_UNTIL(producers == TS_ACTION_QUEUE_SIZE && creator_started && waiting > old_waits);
    hold_creator = false;
    for (unsigned i=0; i<TS_ACTION_QUEUE_SIZE; ++i) assert(!pthread_join(senders[i], NULL));
    WAIT_UNTIL(executed == 1);
    assert(created == 2 && uxQueueMessagesWaiting(fifo) == 15);
    assert(ts_action_manager_quiesce() == ESP_ERR_TIMEOUT);
    assert(ts_action_manager_resume() == ESP_ERR_INVALID_STATE);
    hold_exit = hold_entry = false;
    WAIT_UNTIL(idle());
    assert(executed == 16 && seen == 0xffff && ts_action_manager_resume() == ESP_OK);
    timeouts = ACTION_IDLE_POLLS;
    WAIT_UNTIL(deleted == 2);
    assert(ts_action_manager_execute(&a, &r) == ESP_OK && !strcmp(r.output, "accepted"));
    WAIT_UNTIL(idle());
    assert(created == 3);
    timeouts = ACTION_IDLE_POLLS;
    WAIT_UNTIL(deleted == 3);
    /* Direct control is allowed even during an automation pause. */
    assert(ts_action_manager_quiesce() == ESP_OK && direct_service_admit(&reason) == ESP_OK);
    ts_action_queue_entry_t entry = {.service_operation_id=11, .action.delay_ms=21};
    hold_entry = true;
    assert(xQueueSend(fifo, &entry, 0)); direct_service_finished();
    WAIT_UNTIL(executed == 18);
    assert(ts_action_manager_deinit() == ESP_ERR_TIMEOUT && s_ctx->running);
    hold_entry = false;
    WAIT_UNTIL(idle());
    assert(created == 4 && completed == 1 && executed == 18);
    assert(ts_action_manager_deinit() == ESP_ERR_INVALID_STATE);
    timeouts = 1;
    WAIT_UNTIL(deleted == 4);
    assert(ts_action_manager_deinit() == ESP_OK && !s_ctx);
    join_tasks();
}

int main(void) {
    full_queue();
    puts("PASS FIFO, callback refill, clean results, queued and executing shutdown gates");
    for (int i=0; i<4; ++i) run_cycle();
    puts("PASS action worker: 4 cycles of idle boundary, dual pending gates, 16 concurrent producers, OOM, sync/async/direct restart, quiesce and exit");
    return 0;
}
