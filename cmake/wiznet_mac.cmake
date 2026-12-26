# Adapt only the locked wiznet_common 1.1.0 MAC. The registry copy stays intact.
idf_component_get_property(wiznet_lib espressif__wiznet_common COMPONENT_LIB)
idf_component_get_property(wiznet_dir espressif__wiznet_common COMPONENT_DIR)
set(wiznet_mac "${wiznet_dir}/src/wiznet_mac_common.c")
set(wiznet_output "${CMAKE_BINARY_DIR}/wiznet_mac_common.c")
set(wiznet_tool "${CMAKE_SOURCE_DIR}/tools/prepare_wiznet_mac.py")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${wiznet_tool}" "${wiznet_mac}")
execute_process(COMMAND "${Python3_EXECUTABLE}" "${wiznet_tool}" "${wiznet_mac}" "${wiznet_output}"
                COMMAND_ERROR_IS_FATAL ANY)
get_target_property(wiznet_sources ${wiznet_lib} SOURCES)
list(TRANSFORM wiznet_sources REPLACE "^(.*/)?wiznet_mac_common[.]c$" "${wiznet_output}")
if(NOT wiznet_output IN_LIST wiznet_sources)
    message(FATAL_ERROR "wiznet_common MAC build input changed")
endif()
set_property(TARGET ${wiznet_lib} PROPERTY SOURCES ${wiznet_sources})

# espressif/w5500 2.0.1 maps Sn_SR to Sn_PORT (0x0004). W5500 datasheet
# §3.3, Socket Register Block: Sn_SR is 0x0003. Keep OPEN/CLOSE confirmation.
idf_component_get_property(w5500_lib espressif__w5500 COMPONENT_LIB)
idf_component_get_property(w5500_dir espressif__w5500 COMPONENT_DIR)
set(w5500_mac "${w5500_dir}/src/esp_eth_mac_w5500.c")
set(w5500_output "${CMAKE_BINARY_DIR}/esp_eth_mac_w5500.c")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${w5500_mac}")
file(READ "${w5500_mac}" w5500_code)
string(REPLACE ".reg_sock_sr = W5500_REG_SOCK_SR(0),"
               ".reg_sock_sr = W5500_MAKE_MAP(0x0003, W5500_BSB_SOCK_REG(0)),"
               w5500_fixed "${w5500_code}")
if(w5500_fixed STREQUAL w5500_code)
    message(FATAL_ERROR "W5500 socket register table changed; recheck Sn_SR")
endif()
file(CONFIGURE OUTPUT "${w5500_output}" CONTENT "${w5500_fixed}" @ONLY)
target_include_directories(${w5500_lib} PRIVATE "${w5500_dir}/src")
get_target_property(w5500_sources ${w5500_lib} SOURCES)
list(TRANSFORM w5500_sources REPLACE "^(.*/)?esp_eth_mac_w5500[.]c$" "${w5500_output}")
if(NOT w5500_output IN_LIST w5500_sources)
    message(FATAL_ERROR "W5500 MAC build input changed")
endif()
set_property(TARGET ${w5500_lib} PROPERTY SOURCES ${w5500_sources})
