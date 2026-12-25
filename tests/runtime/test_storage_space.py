"""Run the production console formatters and capture storage --space output."""
from test_console_lifecycle import body, run_native

base = 'components/ts_console/commands/ts_cmd_'
storage = base + 'storage.c'
code = r'''
#include <assert.h>
#include <inttypes.h>
#include <stdarg.h>
#include <string.h>
#include "ts_storage.h"

static char output[512];
static ts_storage_stats_t card;
static int result;
static int ts_console_printf(const char *, ...) __attribute__((format(printf,1,2)));
static int ts_console_printf(const char *fmt, ...) {
    va_list ap;
    va_start(ap,fmt);
    size_t pos=strlen(output);
    int n=vsnprintf(output+pos,sizeof(output)-pos,fmt,ap);
    va_end(ap);
    assert(n>=0 && (size_t)n<sizeof(output)-pos);
    return n;
}
esp_err_t ts_storage_spiffs_stats(ts_storage_stats_t *s){
    *s=(ts_storage_stats_t){.total_bytes=1024,.used_bytes=24,.free_bytes=1000};
    return ESP_OK;
}
esp_err_t ts_storage_sd_stats(ts_storage_stats_t *s){*s=card;return result;}
'''
for fn in ('format_size','print_space','do_storage_space'):
    code += body(storage,fn)
code += body(base+'fs.c','format_size').replace('format_size(', 'fs_size(')
code += r'''
static void expect(bool json, const char *part) {
    output[0]=0;
    assert(!do_storage_space(json));
    assert(strstr(output,part));
}
int main(void){
    char buf[24];
    fs_size(32ULL<<30,buf,sizeof(buf));assert(!strcmp(buf,"32.0G"));
    card=(ts_storage_stats_t){.total_bytes=32ULL<<30,.used_bytes=8ULL<<30,.free_bytes=24ULL<<30};
    expect(true,"\"sd\":{\"total\":34359738368,\"used\":8589934592,\"free\":25769803776}");
    expect(false,"32.0 GB");expect(false,"25%");
    card.cached=true;
    expect(false,"25% (cached)");expect(true,"\"cached\":true");
    card=(ts_storage_stats_t){.total_bytes=UINT64_MAX,.used_bytes=UINT64_MAX-1,.free_bytes=1};
    expect(false,"99%");expect(true,"18446744073709551614");
    card.used_bytes=UINT64_MAX;card.free_bytes=0;
    expect(false,"100%");
    result=ESP_ERR_NOT_FOUND;expect(true,"\"sd\":null");expect(false,"not mounted");
    puts("PASS storage --space and ls: 64-bit JSON, large cards, percent, cached and unmounted");
}
'''
run_native(code, extra_include_dirs=['components/ts_storage/include'])
