/**
 * Clipboard contents for the tests, written by hand in the form that each program uses, and a
 * small reader for them. Only tests use this file: the app reads HTML with the browser.
 */

import type { PastedElement, PastedNode } from './pastedTree.ts';

/** The bullet or number of a Word list. Word writes it as text before the paragraph. */
const marker = (text: string) =>
  `<![if !supportLists]><span style='font-family:Symbol;mso-fareast-font-family:Symbol'><span
style='mso-list:Ignore'>${text}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;
</span></span></span><![endif]>`;

/** One item of a Word list. */
const item = (level: number, bullet: string, text: string) =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${level * 36}.0pt;mso-add-space:
auto;text-indent:-18.0pt;mso-list:l0 level${level} lfo1'>${marker(bullet)}${text}<o:p></o:p></p>`;

/** Word for Windows: a page of a report with everything in it. */
export const WORD = `<html xmlns:v="urn:schemas-microsoft-com:vml"
xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns:m="http://schemas.microsoft.com/office/2004/12/omml"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta http-equiv=Content-Type content="text/html; charset=utf-8">
<meta name=ProgId content=Word.Document>
<meta name=Generator content="Microsoft Word 15">
<style>
<!-- p.MsoNormal { margin:0cm; font-size:11.0pt; } @list l0:level1 { mso-level-number-format:bullet; } -->
</style>
</head>
<body lang=EN-US style='tab-interval:36.0pt'>
<!--StartFragment-->
<h1>Load &amp; strength<o:p></o:p></h1>
<p class=MsoNormal>The <b style='mso-bidi-font-weight:normal'>steel</b> beam costs 50% of
<i>all</i> costs&nbsp;&nbsp;_net_ {A}.<a style='mso-footnote-id:ftn1' href="#_ftn1"
name="_ftnref1" title=""><span class=MsoFootnoteReference><span
style='mso-special-character:footnote'><![if !supportFootnotes]><span
class=MsoFootnoteReference><span style='font-size:11.0pt'>[1]</span></span><![endif]></span></span></a><o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoNormal><span style='font-size:20.0pt;color:red'>Red</span> x<sup>2</sup> and
<a href="https://example.org/a_b?x=1&amp;y=50%25">a site</a><span
class=MsoCommentReference><span style='font-size:8.0pt'><a style='mso-comment-reference:
TJ_1;mso-comment-date:20261225T1200'></a><![if !supportAnnotations]><a class=msocomanchor
id="_anchor_1" href="#_msocom_1" name="_msoanchor_1">[TJ1]</a><![endif]><span
style='mso-special-character:comment'>&nbsp;</span></span></span>.<o:p></o:p></p>
<h2>List</h2>
${item(1, '·', 'First')}
${item(2, 'o', 'Inner')}
${item(1, '·', '[Second]')}
<p class=MsoNormal>Energy:
<!--[if gte msEquation 12]><m:oMath><i><span style='font-family:"Cambria Math",serif'><m:r>&#119864;=</m:r><m:r>m</m:r></span></i><m:sSup><m:e><m:r>&#119888;</m:r></m:e><m:sup><m:r>2</m:r></m:sup></m:sSup></m:oMath><![endif]--><![if !msEquation]><span
style='position:relative;top:3.0pt'><!--[if gte vml 1]><v:shape id="_x0000_i1025"></v:shape><![endif]--><![if !vml]><img
width=60 height=17 src="file:///C:/Temp/clip_image002.png"><![endif]></span><![endif]>.<o:p></o:p></p>
<p class=MsoNormal><!--[if gte vml 1]><v:shape id="Picture 1"></v:shape><![endif]--><![if !vml]><img
width=300 height=200 src="file:///C:/Temp/clip_image004.jpg"><![endif]><o:p></o:p></p>
<p class=MsoCaption>Table <!--[if supportFields]><span style='mso-element:field-begin'></span>SEQ Table<![endif]--><span
style='mso-no-proof:yes'>1</span>: Loads<o:p></o:p></p>
<table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0>
 <tr><td width=100><p class=MsoNormal><b>Beam</b><o:p></o:p></p></td><td><p class=MsoNormal>Load<o:p></o:p></p></td></tr>
 <tr><td width=100><p class=MsoNormal>A&amp;B<o:p></o:p></p></td><td><p class=MsoNormal>-12.5<o:p></o:p></p></td></tr>
</table>
<div style='mso-element:footnote-list'><![if !supportFootnotes]><br clear=all>
<hr align=left size=1 width="33%"><![endif]>
<div style='mso-element:footnote' id=ftn1>
<p class=MsoFootnoteText><a style='mso-footnote-id:ftn1' href="#_ftnref1"
name="_ftn1" title=""><span class=MsoFootnoteReference><![if !supportFootnotes]>[1]<![endif]></span></a>
Without <i>tax</i>.<o:p></o:p></p>
</div></div>
<div style='mso-element:comment-list'><![if !supportAnnotations]><hr class=msocomoff><![endif]>
<div style='mso-element:comment'><p class=MsoCommentText>Is this right?</p></div></div>
<!--EndFragment-->
</body>
</html>`;

/** One part of a sentence in Google Docs, which writes all formatting every time. */
const span = (text: string, style = '') =>
  `<span style="font-size:11pt;font-family:Arial;color:#000000;font-weight:400;font-style:normal;text-decoration:none;vertical-align:baseline;white-space:pre-wrap;${style}">${text}</span>`;
const docsItem = (level: number, text: string) =>
  `<li dir="ltr" style="list-style-type:decimal;font-weight:400;white-space:pre" aria-level="${level}"><p dir="ltr" role="presentation">${span(text)}</p></li>`;

/** Google Docs. Everything is in an element for bold text, and inner lists are beside the items. */
export const GOOGLE_DOCS = `<meta charset='utf-8'><meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1c0e8f2a-7fff-1234-5678-9abcdef01234"><h2 dir="ltr">${span('Method', 'font-size:16pt')}</h2><p dir="ltr">${span('We used ')}${span('two', 'font-weight:700')}${span(' ')}${span('rigs', 'font-weight:700;font-style:italic')}${span(', see ')}<a href="https://docs.example.com/" style="text-decoration:none">${span('here', 'color:#1155cc;text-decoration:underline')}</a>${span('.')}</p><br /><ol>${docsItem(1, 'one')}<ol>${docsItem(2, 'inner')}</ol>${docsItem(1, 'two')}</ol><p dir="ltr">${span('H')}${span('2', 'font-size:0.6em;vertical-align:sub')}${span('O “wet” – ')}</p></b><br class="Apple-interchange-newline">`;

/** LibreOffice Writer. */
export const LIBRE_OFFICE = `<!DOCTYPE html><html><head><meta http-equiv="content-type" content="text/html; charset=utf-8"/><title></title><meta name="generator" content="LibreOffice 24.2.7.2 (Linux)"/><style type="text/css">p { line-height: 115% }</style></head><body lang="en-US" dir="ltr"><h1 class="western">Results</h1>
<p style="line-height: 100%">It is <b>very</b> <u>good</u><a class="sdfootnoteanc" name="sdfootnote1anc" href="#sdfootnote1sym"><sup>1</sup></a>.</p>
<ul><li><p>one</p><ul><li><p>two</p></li></ul></li></ul>
<div id="sdfootnote1"><p class="sdfootnote"><a class="sdfootnotesym" name="sdfootnote1sym" href="#sdfootnote1anc">1</a>Mostly.</p></div></body></html>`;

/** A website with formulas of KaTeX, MathJax and Wikipedia, as Chrome copies it. */
export const WEBSITE = `<html><body><!--StartFragment--><h3 style="box-sizing: border-box; font-weight: 600;">Energy</h3><p style="color: rgb(0, 0, 0); font-weight: 400;">Use <code style="font-family: monospace;">--fast</code> in <span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow><mi>E</mi></mrow><annotation encoding="application/x-tex">E=\\frac{1}{2}mv^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true"><span class="mord">E</span></span></span> or <span class="mwe-math-element"><img src="https://example.org/x.svg" class="mwe-math-fallback-image-inline" alt="{\\displaystyle a\\leq b}"></span>.<span class="Apple-converted-space">&nbsp;</span>Not <span class="katex"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\input{secret}</annotation></semantics></math></span> or <mjx-container display="true"><mjx-assistive-mml><math><mi>y</mi><mo>=</mo><mn>1</mn></math></mjx-assistive-mml></mjx-container>.</p><blockquote><p>Said<br>someone</p></blockquote><pre><code>if (a) {
  b();
}</code></pre><p><a href="javascript:alert(1)">bad</a> <a href="#top">top</a></p><script>alert(1)</script><!--EndFragment--></body></html>`;

/** VS Code. It has colours and even bold letters, but it is a listing. */
export const VS_CODE = `<meta charset='utf-8'><div style="color: #d4d4d4;background-color: #1e1e1e;font-family: Menlo, Monaco, 'Courier New', monospace;font-weight: normal;font-size: 12px;line-height: 18px;white-space: pre;"><div><span style="color: #569cd6;">\\section</span><span style="color: #ce9178;font-weight: bold;">{Title}</span></div><div><span style="color: #d4d4d4;">50\\% of $x$</span></div></div>`;

const VOID = /^(?:meta|br|hr|img|link)$/;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0' };
const decode = (text: string) =>
  text.replace(/&(?:#(\d+)|([a-z]+));/g, (all, code, name) =>
    code ? String.fromCodePoint(Number(code)) : (NAMED[name as string] ?? all),
  );

/** Reads the HTML of the samples. It closes elements only where the HTML says so. */
export function readSample(html: string): PastedNode {
  const root = { tag: 'html', attributes: {}, children: [] as PastedNode[] };
  const open = [root];
  const token =
    /<!--([\s\S]*?)-->|<!(\[[^\]]*\])>|<!DOCTYPE[^>]*>|<\/([\w:-]+)\s*>|<([\w:-]+)((?:\s+[\w:-]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|([^<]+)/gi;
  for (const [, comment, condition, close, name, list = '', text] of html.matchAll(token)) {
    const { children } = open.at(-1)!;
    if (text !== undefined) children.push(decode(text));
    else if (comment ?? condition) children.push({ comment: (comment ?? condition)! });
    else if (close) {
      const index = open.findLastIndex(({ tag }) => tag === close.toLowerCase());
      if (index > 0) open.length = index;
    } else if (name) {
      const attributes: Record<string, string> = {};
      for (const [, key, a, b, c] of list.matchAll(
        /([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
      )) {
        attributes[key!.toLowerCase()] = decode(a ?? b ?? c ?? '');
      }
      const element = { tag: name.toLowerCase(), attributes, children: [] as PastedNode[] };
      children.push(element satisfies PastedElement);
      if (!VOID.test(element.tag)) open.push(element);
    }
  }
  return root;
}
