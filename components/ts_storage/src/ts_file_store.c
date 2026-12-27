#include "ts_file_store.h"
#include "esp_log.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static const char *store_tag = "file_store";

static esp_err_t store_io_error(void)
{
    return errno == ENOSPC ? ESP_ERR_INVALID_SIZE : ESP_FAIL;
}

static int store_file_state(const char *path)
{
    struct stat st;
    if (stat(path, &st) == 0) return S_ISREG(st.st_mode) ? 1 : -1;
    return errno == ENOENT ? 0 : -1;
}

static bool store_remove(const char *path)
{
    return unlink(path) == 0 || errno == ENOENT;
}

static esp_err_t store_prepare(const char *path, const void *bytes, size_t length)
{
    /* Recovery/selection established that the pending name is unused. Never
     * truncate a racing or unrelated file which acquired that name meanwhile. */
    int fd = open(path, O_WRONLY | O_CREAT | O_EXCL, 0666);
    if (fd < 0) return store_io_error();
    esp_err_t ret = ESP_OK;
    size_t offset = 0;
    while (offset < length) {
        ssize_t n = write(fd, (const char *)bytes + offset, length - offset);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) {
            ret = n < 0 ? store_io_error() : ESP_FAIL;
            break;
        }
        offset += (size_t)n;
    }
    if (ret == ESP_OK && fsync(fd) != 0) ret = store_io_error();
    if (close(fd) != 0 && ret == ESP_OK) ret = store_io_error();
    if (ret != ESP_OK) store_remove(path);
    return ret;
}

esp_err_t ts_file_store_recover(const ts_file_store_paths_t *p, bool writing,
    ts_file_store_validate_t validate, void *context)
{
    int current = store_file_state(p->current), pending = store_file_state(p->pending);
    int previous = store_file_state(p->previous);
    if (current < 0 || pending < 0 || previous < 0) return ESP_ERR_NOT_FINISHED;
    if (pending) {
        if (previous) {
            if (current || rename(p->previous, p->current) != 0) return ESP_ERR_NOT_FINISHED;
        }
        return store_remove(p->pending) ? ESP_OK : ESP_FAIL;
    }
    if (!previous) return ESP_OK;
    if (!current)
        return rename(p->previous, p->current) == 0 ? ESP_OK : ESP_ERR_NOT_FINISHED;
    if (validate && validate(p->current, context) != ESP_OK) return ESP_ERR_NOT_FINISHED;
    if (!store_remove(p->previous)) {
        ESP_LOGW(store_tag, "Committed file retained its previous copy");
        return writing ? ESP_FAIL : ESP_OK;
    }
    return ESP_OK;
}

esp_err_t ts_file_store_replace(const ts_file_store_paths_t *p,
    const void *bytes, size_t length,
    ts_file_store_validate_t validate, void *context)
{
    if (!p || !p->current || !p->pending || !p->previous || (!bytes && length))
        return ESP_ERR_INVALID_ARG;
    esp_err_t ret = ts_file_store_recover(p, true, validate, context);
    if (ret != ESP_OK) return ret;
    int current = store_file_state(p->current);
    if (current < 0) return ESP_ERR_NOT_FINISHED;
    ret = store_prepare(p->pending, bytes, length);
    if (ret != ESP_OK) return ret;
    if (current && rename(p->current, p->previous) != 0) {
        ret = store_io_error();
        store_remove(p->pending);
        return ret;
    }
    if (rename(p->pending, p->current) != 0) {
        ret = store_io_error();
        if (current && rename(p->previous, p->current) != 0) return ESP_ERR_NOT_FINISHED;
        store_remove(p->pending);
        return ret;
    }
    if (current && !store_remove(p->previous))
        ESP_LOGW(store_tag, "Committed file retained its previous copy");
    return ESP_OK;
}
