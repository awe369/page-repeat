"""Makes getTextContent({ includeMarkedContent: true }) also report /ActualText: the words as they were typed.
PDF makers add it where the drawn glyphs cannot be read back, as in Hindi. Run after updating vendor/pdfjs."""
import pathlib
p = pathlib.Path(__file__).parent.parent / 'vendor/pdfjs/pdf.worker.min.mjs'
s = p.read_text(encoding='utf8')
old = '_mc${e}`:null,tag:y[0]instanceof Name?y[0].name:null})'
new = '_mc${e}`:null,tag:y[0]instanceof Name?y[0].name:null,actualText:y[1]instanceof Dict&&"string"==typeof y[1].get("ActualText")?stringToPDFString(y[1].get("ActualText")):null})'
if new not in s:
    assert s.count(old) == 1, 'pdf.js has changed: look for beginMarkedContentProps in getTextContent'
    s = '/* Changed for Page Repeat by tools/patch-pdfjs.py: reports ActualText */\n' + s.replace(old, new)
    p.write_text(s, encoding='utf8')
