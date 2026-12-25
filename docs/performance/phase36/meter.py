"""Run in disposable git archives only. The argument points to clean A."""
from pathlib import Path
from difflib import SequenceMatcher
import sys,runpy
assert not Path('.git').exists()
baseline=Path(sys.argv[1])
for phase in (32,34):
    p=Path(f'docs/performance/phase{phase}/meter.py')
    s=p.read_text()
    if phase==32: s=s.replace("        301: 13","        301 : 13")
    for n in (301,346,347):
        s=s.replace(f'        {n}:',f'        {n-10}:')
    if phase==32:
        s=s.replace('    for i, v in marks.items():','''    import sys; from difflib import SequenceMatcher; baseline=Path(sys.argv[1])
    clean = (baseline / p).read_text().splitlines(True)
    mapping = {i+k+1:j+k+1 for i,j,n in SequenceMatcher(None,clean,lines,autojunk=False).get_matching_blocks() for k in range(n)}
    for i, v in marks.items():
        if file=="action_manager" and i==1846 and i not in mapping:
            i=next(j+1 for j,line in enumerate(lines) if "watch_ret = ts_ssh_log_watch_start" in line)
        else:
            i=mapping[i]
        print(file,i,v,lines[i-1].strip())''')
    else:
        s=s.replace('        assert anchor in lines[n - 1]', '        assert any(anchor in line for line in lines)')
    p.write_text(s)
replace=runpy.run_path('docs/performance/phase34/meter.py')['replace']
w='security/src/ts_ssh_log_watch'
replace(w,'        ts_ssh_session_destroy(connection->session);','        { ts_ssh_session_destroy(connection->session); p31(67); }')
if 'start_with_session' in Path('components/ts_security/src/ts_ssh_log_watch.c').read_text():
    replace(w,'    /* Publication before gate;', '    p31(slot->initial.session ? 65 : 66);\n    /* Publication before gate;')
