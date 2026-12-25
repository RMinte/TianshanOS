# TianShanOS Storage Component

set(TS_STORAGE_SRCS
    "src/ts_storage.c"
    "src/ts_storage_vfs.c"
    "src/ts_file_store.c"
    "src/ts_storage_spiffs.c"
    "src/ts_storage_sd.c"
    "src/ts_storage_auto.c"
    "src/ts_storage_paths.c"
)

idf_component_register(
    SRCS ${TS_STORAGE_SRCS}
    INCLUDE_DIRS "include"
    REQUIRES ts_core fatfs spiffs vfs
    PRIV_REQUIRES driver sdmmc ts_event esp_hw_support
)

target_link_options(${COMPONENT_LIB} INTERFACE "-Wl,--wrap=esp_vfs_register_fs" "-Wl,--wrap=esp_vfs_unregister")
