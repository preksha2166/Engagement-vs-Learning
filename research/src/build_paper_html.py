"""Render paper/draft.md to a self-contained paper/paper.html (figures embedded) for reading/printing to PDF."""
import base64
import re

import markdown

from config import RESEARCH_ROOT

PAPER = RESEARCH_ROOT / "paper"
CSS = """
body{font-family:Georgia,'Times New Roman',serif;max-width:780px;margin:40px auto;padding:0 20px;color:#191919;
line-height:1.55;font-size:15px}
h1{font-size:24px;line-height:1.25}h2{font-size:19px;margin-top:2em;border-bottom:1px solid #ddd;padding-bottom:4px}
h3{font-size:16px;margin-top:1.6em}table{border-collapse:collapse;margin:1em 0;font-size:13px}
th,td{border-bottom:1px solid #ddd;padding:4px 10px;text-align:left}th{border-bottom:2px solid #999}
img{max-width:100%;display:block;margin:1em auto}code{font-size:13px;background:#f4f4f4;padding:1px 4px}
em{color:#444}@media print{body{margin:0;font-size:11pt}h2{page-break-after:avoid}img,table{page-break-inside:avoid}}
"""


def embed(m):
    alt, src = m.group(1), m.group(2)
    p = (PAPER / src).resolve()
    data = base64.b64encode(p.read_bytes()).decode()
    return f"![{alt}](data:image/png;base64,{data})"


def main() -> None:
    md = (PAPER / "draft.md").read_text(encoding="utf-8")
    md = re.sub(r"!\[([^\]]*)\]\(([^)]+\.png)\)", embed, md)
    body = markdown.markdown(md, extensions=["tables", "sane_lists"])
    title = re.search(r"^# (.+)$", md, re.M).group(1)
    html = f"<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><title>{title}</title><style>{CSS}</style></head><body>{body}</body></html>"
    (PAPER / "paper.html").write_text(html, encoding="utf-8")
    print(f"wrote {PAPER / 'paper.html'} ({len(html)//1024} KB)")


if __name__ == "__main__":
    main()
