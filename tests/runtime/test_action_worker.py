"""Production action worker lifecycle with a bounded queue and virtual idle time."""
from pathlib import Path
import re
from test_console_lifecycle import RTOS, body, run_native

path = Path('components/ts_automation/src/ts_action_manager.c')
source = path.read_text()
declarations = '\n'.join(re.findall(
    r'^#define ACTION_(?:TASK_STACK_SIZE|TASK_PRIORITY|IDLE_POLLS)\s+.*$', source, re.M))
for name in ('action_manager_ctx_t', 'action_completion_t'):
    end = source.index('} ' + name + ';') + len('} ' + name + ';')
    declarations += '\n' + source[source.rindex('typedef struct {', 0, end):end]
functions = [
    'completion_release', 'ensure_executor_locked', 'ts_action_manager_init',
    'action_admit', 'action_finished', 'direct_service_admit', 'direct_service_finished',
    'entry_finished', 'ts_action_manager_quiesce', 'ts_action_manager_resume',
    'prepare_action_entry', 'action_manager_execute', 'ts_action_manager_execute',
    'action_queue', 'ts_action_queue', 'ts_action_cancel_all', 'ts_action_manager_deinit',
    'action_executor_task',
]
run_native(RTOS + Path('tests/runtime/test_action_worker.c').read_text(),
           extra_headers={'freertos/FreeRTOS.h': '', 'freertos/semphr.h': '',
                          'worker_types.inc': declarations + '\n',
                          'worker.inc': '\n'.join(body(path, name) for name in functions)},
           extra_include_dirs=['components/ts_automation/include', 'components/ts_security/include'])
