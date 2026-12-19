string(TIMESTAMP now "%s" UTC)
math(EXPR midnight "${now} / 86400 * 86400")
file(WRITE ts_firmware_day.tmp "#define TS_FIRMWARE_DAY ${midnight}LL\n")
configure_file(ts_firmware_day.tmp ts_firmware_day.h COPYONLY)
