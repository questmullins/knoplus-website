# Downloads every Google Fonts stylesheet the site asks for and saves the latin font files to nextjs-elements/public/fonts,
# so pages load fonts from kno.plus instead of Google. Run from the repo root: python3 scripts/selfhost-fonts.py nextjs-elements
# (it reads font URLs from the pages, so run it before pointing new pages at /fonts/fonts.css).
import re, sys, os, hashlib, urllib.request, pathlib
root = pathlib.Path(sys.argv[1])  # nextjs-elements
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
pat = re.compile(r"https://fonts\.googleapis\.com/css2\?[^\"')\s\\]+(?:\\u0026display=swap)?")
files = [p for d in ("app","components","public") for p in (root/d).rglob("*") if p.is_file() and p.suffix in (".css",".html",".tsx",".ts",".js",".txt",".json")]
urls = set()
for p in files:
    t = p.read_text(errors="ignore")
    for m in pat.findall(t): urls.add(m)
def get(u):
    req = urllib.request.Request(u, headers={"User-Agent": UA}); return urllib.request.urlopen(req, timeout=60).read()
out = pathlib.Path(root/"public/fonts"); (out/"files").mkdir(parents=True, exist_ok=True)
blocks = {}
for u in sorted(urls):
    clean = u.replace("\\u0026","&").replace("&amp;","&")
    css = get(clean).decode()
    for sub, body in re.findall(r"/\*\s*([\w-]+)\s*\*/\s*(@font-face\s*{[^}]*})", css):
        if sub not in ("latin","latin-ext"): continue
        src = re.search(r"url\((https://fonts\.gstatic\.com/[^)]+)\)", body).group(1)
        name = hashlib.sha1(src.encode()).hexdigest()[:16] + ".woff2"
        if not (out/"files"/name).exists(): (out/"files"/name).write_bytes(get(src))
        local = body.replace(src, "/fonts/files/" + name)
        key = re.sub(r"\s+", " ", local)
        blocks[key] = f"/* {sub} */\n{local}"
(out/"fonts.css").write_text("/* Fonts served from kno.plus itself (from Google Fonts, SIL Open Font License), so visitors' browsers never contact Google.\n   Rebuild with scripts/selfhost-fonts.py. */\n" + "\n".join(blocks.values()) + "\n")
print(len(urls), "urls", len(blocks), "faces", len(list((out/'files').iterdir())), "files")
