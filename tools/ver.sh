# bump all versions touched: extras, nowcast-mode, styles, ensemble, split, export, shell
cd /tmp/ag/v3-next; python3 - "$@" <<'P'
import re,sys,glob
R='/tmp/ag/v3-next/'
for f in sys.argv[1:]:
    vs=[]
    for g in glob.glob(R+'*.js')+glob.glob(R+'*.html'):
        s=open(g).read(); vs+=[int(v) for v in re.findall(re.escape(f)+r'\?v=(\d+)',s)]
    if not vs: print('no refs',f); continue
    n=max(vs)+1
    for g in glob.glob(R+'*.js')+glob.glob(R+'*.html'):
        s=open(g).read(); t=re.sub(re.escape(f)+r'\?v=\d+',f'{f}?v={n}',s)
        if t!=s: open(g,'w').write(t)
    print(f,n)
s=open(R+'sw.js').read(); s=re.sub(r'shell-(\d+)',lambda m:f'shell-{int(m[1])+1}',s); open(R+'sw.js','w').write(s); print(re.search(r'shell-\d+',s)[0])
P
