"""Add per-core task accounting to a disposable P3.6 metered archive only."""

from pathlib import Path
import os

root = Path.cwd()
assert not (root / ".git").exists()
kernel = Path(os.environ["IDF_PATH"]) / "components/freertos/FreeRTOS-Kernel/tasks.c"
api = root / "components/ts_api/src/ts_api_system.c"
src = api.read_text()
assert 'cJSON_AddNumberToObject(data,"watch_cpu"' in src
assert not (root / "p37_tasks.c").exists()


def insert(s, key, addition):
    assert s.count(key) == 1
    return s.replace(key, key + "\n" + addition)


# Use the same elapsed slice as IDF. No string lookups or allocation in scheduler.
s = insert(
    kernel.read_text(),
    "PRIVILEGED_DATA static portMUX_TYPE xKernelLock = portMUX_INITIALIZER_UNLOCKED;",
    "static volatile uint32_t p37[2][64];\nuint32_t p37_read(unsigned c,unsigned k){return p37[c][k];}",
)
s = insert(
    s,
    "pxCurrentTCBs[ xCurCoreID ]->ulRunTimeCounter += ( ulTotalRunTime - ulTaskSwitchedInTime[ xCurCoreID ] );",
    """                    unsigned id37=pxCurrentTCBs[xCurCoreID]->uxTCBNumber;
                    p37[xCurCoreID][id37<64?id37:0] += ulTotalRunTime-ulTaskSwitchedInTime[xCurCoreID];""",
)
(root / "p37_tasks.c").write_text(s)
api.write_text(
    insert(
        src,
        'cJSON_AddNumberToObject(data,"at_us",(double)esp_timer_get_time());',
        """
    extern uint32_t p37_read(unsigned,unsigned);
    cJSON *ledger=cJSON_AddArrayToObject(data,"p37");
    for(unsigned j=0;j<=actual_count && ledger;j++){
        unsigned id=j==actual_count?0:task_array[j].xTaskNumber;
        if(id>=64)continue;
        cJSON *row=cJSON_CreateArray();
        if(!row)break;
        cJSON_AddItemToArray(ledger,row);
        cJSON_AddItemToArray(row,cJSON_CreateNumber(id));
        cJSON_AddItemToArray(row,cJSON_CreateString(id?task_array[j].pcTaskName:"overflow"));
        cJSON_AddItemToArray(row,cJSON_CreateNumber(p37_read(0,id)));
        cJSON_AddItemToArray(row,cJSON_CreateNumber(p37_read(1,id)));
        cJSON_AddItemToArray(row,cJSON_CreateNumber(id?task_array[j].ulRunTimeCounter:0));
    }""",
    )
)
with (root / "CMakeLists.txt").open("a") as f:
    f.write(
        """
idf_component_get_property(lib37 freertos COMPONENT_LIB)
get_target_property(src37 ${lib37} SOURCES)
set(new37 "")
set(found37 0)
foreach(file IN LISTS src37)
  if(file MATCHES "(^|/)tasks[.]c$")
    list(APPEND new37 "${CMAKE_SOURCE_DIR}/p37_tasks.c")
    math(EXPR found37 "${found37}+1")
  else()
    list(APPEND new37 "${file}")
  endif()
endforeach()
if(NOT found37 EQUAL 1)
  message(FATAL_ERROR "Expected a single FreeRTOS tasks.c")
endif()
set_property(TARGET ${lib37} PROPERTY SOURCES ${new37})
target_include_directories(${lib37} PRIVATE "$ENV{IDF_PATH}/components/freertos/FreeRTOS-Kernel")
"""
    )
