# Reda

An open-source desktop LaTeX editor with the compiler built in, for Windows and Ubuntu.
The name is Swedish for "order, clarity".

**Status:** early development (v0.1). You can open a folder, write in a visual view or in LaTeX with
a PDF preview beside it, get errors explained in plain English, and let an AI assistant work on your
documents. It has been tried by hand on Windows 11 only. On Ubuntu 24.04, only the automatic tests have
run so far.

## What it does

- Shows a document as formatted text or as LaTeX code, and switches at any time. Both views work on
  the same file, and code that you do not edit stays exactly as it is.
- Compiles 3 seconds after you stop typing, or at once with Ctrl+S. Both also save the file, even while
  another compile is running.
- Stops a compile that never ends, so a mistake cannot block you.
- Explains common LaTeX errors, jumps to the right line and fixes some of them with one click.
- Keeps the last good PDF on screen while there are errors.
- Finds and copies text in the PDF, and follows its links.
- Downloads LaTeX packages the first time a document uses them. After that it works offline.

- Keeps older versions of a project, shows which words have changed and brings any version back.
- Keeps a second copy of every project on a USB drive, a network drive or in a cloud folder, if you want.

Your documents stay ordinary `.tex` files. Build files go in a hidden `.build` folder next to them, and
older versions in a hidden `.reda` folder in the project.

## First start

Without a folder open, Reda shows a welcome page. "Try the sample document" puts a small document in
`Reda sample` in your documents folder. It is your own copy, and Reda never replaces it. Reda opens
the last folder again when it starts. The arrow beside "Open folder" lists the eight folders that
were open most recently.

The gear at the top right (Ctrl+comma) opens the settings: light or dark colors, the pause before a
compile, the longest time for a compile, and a list of all keyboard shortcuts.

The colors are based on [Rosé Pine](https://rosepinetheme.com), and the font is
[JetBrains Mono](https://www.jetbrains.com/lp/mono/). Both are included.

## New documents

Click **New** at the top, or press Ctrl+N.

1. Choose a template: blank, report, tech memo or article. Each shows a picture of its
   first page.
2. Type a title and your name. Reda remembers the name for the next document.
3. Choose the paper: US Letter or A4. The first time, Reda chooses the one that is usual in your country.
   After that it remembers your last choice. Your own templates keep the paper that they have.
4. Click **Create**. Reda makes a folder named after the title and opens the document in it.

**Blank** is an empty page. The cursor is already on it, so you can start to type at once.

You can also use any folder of your own as a template: "Add your own template" copies it into
Reda's own list. Later changes to the original folder do not change the template.

## When a compile takes long

Some mistakes make LaTeX run forever, for example a command that uses itself: `\newcommand{\x}{\x}`.

1. After 20 seconds, the bar at the bottom says "Still compiling" and shows **Stop**. Your text stays as it is.
2. After two minutes, Reda stops the compile itself. For a very long document, choose 5, 10 or 30 minutes in
   the settings. Downloading LaTeX packages does not count.
3. The problem list says that the compile was stopped and, if Reda can tell, which file LaTeX was reading.
4. Correct the text. Reda compiles again after your next change. The last good PDF stays on screen until then.

You can go on typing all the time, and Reda goes on saving. It also stops an endless compile by itself when
a corrected text is waiting. Opening another file or folder stops the old compile at once.

## Saving the PDF and printing

**Save PDF** above the preview (Ctrl+Shift+S) saves a copy of the PDF where you choose. The next
time, the same button updates that copy. The arrow beside it saves in another place, shows the copy
in its folder, prints (Ctrl+P), or saves a [PDF with notes](#notes-in-the-text). If the document has errors and the PDF is older than the text, Reda
says so before it saves.

## Document settings

Click the button with the sliders above the text, or the "Document settings" box in the visual view.
A panel opens with the title, author, date, paper, margins, font size, line spacing, columns, page
numbers and the style of citations. The PDF follows after each choice, and Ctrl+Z in the text takes a
choice back.

- "Other..." in a list lets you type a value of your own, such as a margin of 2 cm.
- Reda changes only the code of that one setting. Code that the panel does not know stays as it is
  and is listed under "Custom".
- "Edit code" shows the LaTeX code of the settings.

## Opening files and updates

The installed Reda opens `.tex` files with a double-click. It opens the folder of the file too, or
the recent folder that contains it.

At every start, Reda looks on GitHub for a new version and downloads it in the background. A button
at the bottom then offers to restart. On Windows the new version is also installed when you close
Reda. On Ubuntu it waits for the button, because installing asks for your password. The settings show
the version and can turn this off.

## Images

Paste a screenshot, or drag a PNG, JPG or PDF file into the text. Reda saves a copy in the folder
`figures` next to your document, inserts a figure and puts the cursor in its caption. The figure goes
after the paragraph with the cursor. LaTeX decides where it appears in the PDF.

In the visual view, a figure shows its picture with the caption as normal text below it.

1. Type the caption. Bold text, formulas and citations work there too. Enter goes on after the
   figure.
2. Click the picture. A bar with controls appears above it.
3. Choose a width, or type a percentage of the text width from 5 to 100. An image that is higher than
   wide stays within 80 % of the page height, so that there is room for its caption.
4. Choose a placement. "Near this text" lets LaTeX find a good place, "Top of a page" puts the figure
   there, and "Exactly here" does not let it move.
5. "Replace image" shows another file and keeps the caption, the width and the label. Dropping a file
   on the picture does the same, and so does pasting while the picture is selected.
6. Press Escape, or click elsewhere, to close the controls. Delete removes the figure from the text.

Every choice is one step for Ctrl+Z. Reda never deletes the image file. If a file is missing, "Find
image" lets you choose it. Cropped or turned images and drawings are shown as a box with their code,
because the picture would differ from the PDF.

### Images side by side

1. Drag an image file onto the left or right edge of a picture. A strip shows where it will go. In the
   middle of the picture, it replaces that image instead. Without dragging: click the picture, then
   "Add image beside it", or press Ctrl+K and type "side by side".
2. The figure now has the images (a) and (b). Its caption and label stay for the whole figure. Click below
   a picture to write a caption of its own. Tab goes to the next one, and Enter to the shared caption.
3. Click a picture for its controls: its width, the arrows to change places with its neighbour, "Replace
   image", "Add image beside it" and "Remove image". With one image left, it is a normal figure again,
   and the caption of that image is added to the shared one.
4. Two or three images fit in a row, and four make two rows. An image that is too wide for its row goes
   below the others, and comes back when it fits again.
5. Insert, Reference lists the figure and each image, such as "Figure 2a".

Reda uses the LaTeX package `subcaption` and adds it to your document. If the open file is a chapter, Reda
says which line to add to the main file. Figures with `subfigure` that you wrote yourself are shown as
pictures too, if Reda can tell exactly what the PDF shows. Otherwise you see a box with the code.

## Tables

Copy cells in Excel, Google Sheets or LibreOffice and paste them into the text. Reda inserts a table
after the paragraph with the cursor and puts the cursor in its caption. The first row becomes the
heading, unless it only has numbers, and columns of numbers are aligned to the right. Paste with
Ctrl+Shift+V to get the cells as plain text instead.

In the visual view, a table looks like it does in the PDF. Click a cell and type.

- Tab goes to the next cell. In the last cell it adds a row. Enter and the arrow keys move too, and
  Escape closes the table.
- The bar above the table adds, moves and removes rows and columns, aligns a column and gives the
  table a heading. "Several pages" lets a long table continue on the next page, with its heading
  again.
- Cells with a formula or other LaTeX show their code while you edit them.
- Copied cells go into the table from the open cell on, and the table grows if it has to.
- A table with joined cells, colors or other unusual code stays a box with its code.

## Pasting from Word, Google Docs and websites

Copy text in Word, Google Docs, LibreOffice or on a website, and paste it into the visual view.

- **Headings, bold and italic text, lists, links, tables, footnotes and quotes** become LaTeX. Fonts, colors and sizes
  are left out.
- "Heading 1" becomes the highest heading of your document: a chapter in a report or book, a section in an article.
  The others follow. No level is skipped below the heading above the cursor. In a list, a heading becomes bold text.
- **A message says what is missing**, such as "2 pictures and 1 comment were not pasted." Copy pictures one by one, and
  paste each of them.
- **Equations from Word are not converted yet.** Their places are marked with "TODO: equation" and what can be read of
  them. "Check document" lists them all. Formulas on many websites, such as Wikipedia, are kept.
- In a heading, a caption or bold text, only words with their formatting are pasted, because nothing else fits there.
- Links need the package `hyperref`, and Reda adds it. In a file that another file includes, the address is written
  after the text instead, unless the document has the package already.
- **Ctrl+Z takes everything back in one step. Ctrl+Shift+V pastes only the text.**

The code view pastes only the text, as it was copied. Text without formatting, for example from a code editor, is
pasted as before in both views.

## Signs such as ≤, σ and →

LaTeX leaves out characters that its font does not have, for example ≤ and most Greek letters.

- **In the visual view**, just type or paste them. Reda writes the LaTeX command, such as `$\leq$`, and shows the
  sign. This also works in headings, captions, cells of tables and equations.
- **In the code view**, everything stays as you type it. The problem list shows every line with a missing
  character, with a button that writes the command.
- Reda does not replace anything in links, labels, file names, comments and code listings. It also leaves the
  signs alone if your document sets a font that has them, or defines them itself.

"Check document" shows missing characters first, and they cannot be ignored.

## Citations

Paste a DOI, such as `10.1038/171737a0` or its `https://doi.org/` address. Reda looks up the source,
adds it to your `.bib` file and replaces the DOI with a citation. If the document has no list of
references yet, Reda creates `references.bib` and shows the list at the end of the document. Inside
`\cite{}`, only the name of the source is added. Ctrl+Shift+V pastes the DOI as text.

The DOI, which goes to doi.org, is the only thing from your document that Reda sends anywhere.

## Inserting and referring

Click **Insert** (the plus above the editor), or type `/` on an empty line and go on typing to search:
figure, table, equation, reference, citation, footnote, table of contents, symbol list, page break or code. The menu

figure, table, equation, reference, citation, footnote, table of contents, page break, program code or LaTeX code. The menu
also has **Note**, which is about words that are already there.

- **Reference** lists the figures and their parts, tables, equations and sections with their captions. Reda writes the
  word too, as in "Figure 2", and gives the target a label if it has none.
- **Citation** searches your sources by author and title. Paste a DOI there to add a new source.
- In the code view, the same lists open inside `\ref{` and `\cite{`.

The visual view shows the numbers of the PDF. Hold the mouse on a reference to see what it points to, and
click it to go there. A reference to something that does not exist is red.

## Files and chapters

The list at the left shows the LaTeX files of the folder. Click one to open it.

**New chapter**, above the list, asks for a title and a place. Reda creates a file in the folder `chapters`, adds
the line that includes it to the main document, and opens it with the cursor below the heading. The first
choice is the end of the text, before the references and the appendix.

Right-click a file, or click the three dots beside it, for more:

- **Rename** also changes every line that includes the file. The window lists these lines first.
- **Duplicate** makes a copy, such as `intro-copy.tex`, and opens it.
- **Show in folder** opens the folder of the file.
- **Delete** moves the file to the recycle bin. The window lists the lines that still include it and can remove
  the file from them too.

Reda saves a version before it renames or deletes, so the history can bring a file back.

## Find in all files

Press Ctrl+Shift+F, or click the magnifying glass above the list of files. Type a text, and Reda lists every place
in the LaTeX and `.bib` files of the folder. Click a place to go there. The two buttons beside the text match
capitals and whole words.

**Replace all** changes all of them, after saving a version. The list follows your changes. Ctrl+F still
searches only the open file.

## Outline and word count

The headings are listed below the files, also those of included files. Click one to go there.

The bar at the bottom counts the words of the whole document, or of the selection. Headings and captions
count; equations, tables and citations do not.

## Notes in the text

A note is a comment for yourself or from a reader. It is never in the PDF.

1. Select some words and click **Note** above the editor, or press Ctrl+Shift+N. Without a selection, the note is
   about the whole paragraph.
2. Write the note on its card. The card is beside the text, or below the paragraph if the window is narrow. Escape
   goes back to the text.
3. Click **Done** on the card when nothing is left to do. Ctrl+Z brings the note back.

Click the marked words to see their card, and the card to see its words. **Notes**, at the right above the editor,
lists the notes of all files; click one to go there. There you can also enter your name for new notes.

- If the words are changed later, the note stays at its paragraph and says what the words were.
- If you delete a whole paragraph, its notes go with it, and Reda says so. Cut and paste moves them along. A copy has
  no notes.
- An AI assistant that uses Reda's connection can read the notes, answer them on the card and mark them as done. So
  "make this shorter" can belong to one exact sentence.

**Save PDF with notes**, in the menu next to Save PDF, saves a PDF for a reader. Its pages are wider, and the notes are
in the new margin, with numbers at their words. Lines and pages stay the same as in the normal PDF. Notes without
enough room are on a page at the end.

In the file, a note is a LaTeX comment above its paragraph. Other editors keep it, and you can write one by hand:

```latex
% Note by You on "bends slightly"
% | Can this be shorter?
% Answer by AI assistant
% | It has five words less now.
The load is small, and the beam bends slightly.
```

`(place 2)` after the quoted words means the second time that the paragraph has them. Without `on "..."`, the note is about
the whole paragraph.

## Values

A value is a number with a name. Select a number such as "4.27 mm", click **Make this a value** and give
it a name of at least two words, such as "max deflection". Reda then shows the other places with the same
number, and you choose for each one whether it uses the value too.

Click a value in the visual view, or choose **Value** in the Insert menu, to open the list of all values.
Changing a number there changes it everywhere.

The values are in the file `values.tex` next to your document, as ordinary LaTeX commands, so a script can
write them too:

```latex
\newcommand{\maxDeflection}{\qty{4.27}{\milli\metre}}
```

## Numbers with units

LaTeX prints numbers with units well with the package `siunitx`. In the visual view they look like text, just as
in the PDF: `\qty{5}{\newton\metre}` is shown as "5 N m".

- **Type it and accept the offer.** After text such as "5 Nm", "20 °C" or "9.81 m/s^2", a small button offers to write it
  properly. Click it or press Tab. Escape or typing on makes it disappear, and nothing changes by itself.
  The × switches the offer off; **Offer quantities while typing** in the command box (Ctrl+K) switches it on again.
- **Click a quantity to change it.** The number and the unit are two fields. Write the unit as normal text, such as `kN/m^2`,
  `um` or `degC`. The line below shows what the PDF will print. Enter closes the box, and Escape
  too. If Reda does not know the unit, it says so and leaves your text as it was.
- **To write a new one**, choose **Quantity with unit** in the Insert menu, after typing `/` or in the command box.

Reda adds the package `siunitx` to the document if it is missing. In a chapter in its own file, it tells you
which line the main document needs. In a table, click the cell to change a quantity there as code. Quantities with unusual
options or units stay a small box with their code, because Reda shows only what it is sure about.

## Symbol list

A technical report often has a list of its symbols, with what each one means and its unit. Reda collects the
symbols from the equations of all files.

1. Choose **Symbol list** in the Insert menu. A panel shows the symbols that it found.
2. Click **Add the list to the document**. The list goes below the table of contents, or before the first heading.
   In a document with several files, Reda opens the file where the list is.
3. Type the meaning and the unit of each symbol, such as "N/mm^2". Tab goes to the next field.
4. The cross leaves a symbol out, for example the letter that a sum counts with. It is then below the list, and a click
   there brings it back. The last row adds a symbol that Reda did not find.

Open the panel again after you have changed equations. New symbols are under "Not in the list yet", and the others say
"not in the document any more" but stay until you remove them. Click a symbol to go to its first use.

- **The list is a normal table in your document.** You can also change it there, move it, or rename its heading.
  Keep the line `% Symbol list of Reda.` above it, because Reda finds the list by it.
- Reda does not list numbers, functions such as `\sin`, upright words, units, the d of dx and the letters that sums count
  with. It also leaves out π, Euler's number, and i and j where they are an index. `F_x` and `F_{x}` are the same symbol.
- **Check document** names symbols that are not in the list or have no meaning yet.
- If you used the package `nomencl`, the list starts with the meanings in your `\nomenclature` commands.

## Check before handing in

Open the problem list and click **Check document**. Reda compiles once more and lists what LaTeX accepts
but a reader would notice: broken references, figures and tables without a caption or never mentioned in
the text, leftover notes such as TODO, repeated words, text that runs into the margin, blurry images and characters that are missing. Click a line to go there.

**Ignore** hides something that is there on purpose, also the next time. The list follows your changes,
and when it is empty you can save the PDF from there. Open [notes](#notes-in-the-text) are one line of the list.

## Documents that need something Reda does not have

Some documents work elsewhere but not in Reda at first. The problem list says why, and often has a button that
changes the document for you. One Ctrl+Z takes such a change back.

- **`biblatex` with Biber**: Reda does not include Biber. **Use BibTeX instead** changes one option of the package.
  A few styles, such as `apa`, only work with Biber; the problem list says so.
- **Lists that would be missing without a word**: some packages need another program that sorts the entries, and
  Reda does not run it. The document compiles, and the list is not in the PDF. The problem list warns you:
  - `glossaries`: **Let LaTeX sort the glossary** changes the commands, and the glossary appears. If they are in
    several files, the text says what to change.
  - `nomencl`: use Reda's own [symbol list](#symbol-list) instead. It takes over the meanings that you wrote.
  - `makeidx` and `imakeidx`: compile the finished document with another LaTeX program to get the index.
- **Documents for pdfLaTeX or a newer LaTeX**, for example from Overleaf: the problem list names the line and can
  remove it, such as `\pdfminorversion=7`, `\input{glyphtounicode}`, `\DocumentMetadata{...}` or the option `pdftex`.
- **A font that is not on this computer**: **Use the default font** removes the line that chooses it.
- **`_` in a DOI with `natbib`**: **Add the package url** makes the list of references work.
- **`minted`** starts other programs, which Reda blocks for safety. Use `listings` instead.
- **A few templates**, such as `asmeconf`, refuse the kind of LaTeX that Reda uses. They only work elsewhere.

## The command box

Press Ctrl+K, or click **Commands** at the top, and type what you want to do in your own words, such as "new
paragraph", "add a table" or "margins". Small typing mistakes are fine.

- Every line says how to do it by hand. Below the list is the LaTeX code, if there is any.
- **Enter does it for you**, at the cursor. Gray lines are only explained, or are not possible right now. The
  text below the list says why.
- Without a search, the box lists everything it knows.

## The visual view

Click **Visual** above the editor, or press Ctrl+Alt+V.

- Headings, bold and italic text and lists look formatted. The buttons above the text change them.
- The square sigma button (Ctrl+Shift+M) inserts a centered, numbered equation. The other sigma
  button (Ctrl+Shift+E) inserts a formula inside a sentence. A button below the equation moves it from
  one place to the other.
- In a narrow window, some buttons move into the menu **More** (three dots).
- Click an equation to edit it. Type `/` for a fraction, `^` for a superscript, `_` for a subscript
  and names such as `alpha` or `sqrt`. The keyboard symbol opens a panel with more symbols.
- Everything else, such as unusual tables and your own commands, is a small box. Click it to edit
  its LaTeX code, and press Escape to close it.

Double-click in the PDF to go to that word in the editor. "Show in PDF" (Ctrl+Alt+J) goes the other
way.

## Finding, copying and following links in the PDF

Click the PDF first. Its border shows that the keyboard now works there.

- **Find:** press Ctrl+F, or use the magnifying glass above the PDF. Enter goes to the next result, Shift+Enter to
  the previous one, and Escape closes the search. In the text, Ctrl+F still searches the text.
  - Capitals make no difference, and words that are split at the end of a line are found too.
  - `cafe` also finds "café". If you type the accent, only words with the accent are found.
- **Copy:** select text with the mouse and press Ctrl+C. The lines stay as they are in the PDF. Ctrl+A selects the
  page, and Shift with a click extends the selection, also to a later page.
- **Links:** click a reference, a citation, a footnote or a line in the table of contents to go there. **Back** in the
  corner, or Alt+Left, returns.
- **Web and mail links:** Reda shows the complete address and asks before it opens your browser or mail program. It
  never follows links to files, programs or scripts.

**The PDF only has links if the document loads the package `hyperref`.** New documents
from Reda's templates have it. In other documents Reda does not add it by itself, because it can change how they
look. For links there, add this line above `\begin{document}`:

```latex
\usepackage[hidelinks]{hyperref}
```

## Tables and plots from data

Drop a `.csv` or `.tsv` file into the text, or choose **Data** in the Insert menu, and pick **Table** or
**Plot**. For a plot you choose the columns, the labels and whether to show lines or points, with a preview.

- **A plot reads the file** at every compile, so it is right again as soon as the file changes.
- **A table remembers its file.** When the file changes, Reda shows which cells would change, and updates
  them when you say so. Your own heading stays.
- A file from outside the project is copied to the folder `data`. A file that is in the project already stays
  where it is.
- Decimal commas, semicolons, a line with units and notes at the top all work.

## Program code

Drop a script (`.m`, `.py`, `.ino`, `.c`, `.cpp` and others) into the text, or choose **Program code** in the
Insert menu. The PDF then prints the file as a numbered listing, for example in an appendix. The cursor goes into the caption.

- **The PDF follows the file.** When the script changes, Reda compiles again.
- A script from outside the project is copied to the folder `code`, and from then on the PDF uses that copy. A script
  that is in the project already stays where it is.
- Click the card to print only some lines, choose another file, show the file in its folder or take it out
  of the document. The line numbers in the PDF are those of the file.
- **Reference** in the Insert menu lists program code like figures and tables.
- Reda adds what is needed at the top of the document. If you have your own `\lstset`, it stays in charge of the look.
- Languages that LaTeX does not know, such as TypeScript or Julia, are printed without marked keywords.
- A script that is not saved as UTF-8 can lose letters such as `ü`. Reda converts its copy. For a script that
  stays in place, it says what to do.

The version history contains the scripts that a document prints, so restoring an older version brings them back.
Code that you typed into the document itself, in a `lstlisting`, stays as it is.

## One document, several versions

Make a full and a short version from the same text. Add their names under **Versions** in the document
settings. Then select text and choose **Only in** above the editor. A line at the side shows such text, and it
is pale when the PDF does not contain it.

The menu above the PDF switches between the versions. The word count, the numbers of figures and the check
follow the version that is shown. **Save every version**, in the menu next to Save PDF, saves them all at once.

## Changes by an AI assistant

When an assistant edits your document through Reda's own connection, a bar above the editor says how many
changes it made. **Review** shows them one by one: new text is green, removed text is red and crossed out.
**Keep** or **Undo** each change, or all of them at once. Typing inside a change keeps it.

The edits are saved right away, and the marks stay until you have decided, also after you close Reda. A
file that the assistant created counts as one change. If you delete it, it goes to the recycle bin. You can
turn the review off in the settings. Answers to your notes are not counted, because they are not in the PDF.

## Version history

Reda saves versions of your project while you work, so you can always go back. Everything stays on your
computer, and no account is needed.

1. Write as usual. Reda saves a version when you open a project, about every ten minutes while something
   changes, and when you close it. It also saves one before an AI assistant starts to edit.
2. At a moment that matters, click **History** at the top right (Ctrl+Shift+H), type a name such as "Sent
   to professor" and click "Save a version". Named versions are bold in the list.
3. The versions are drawn as a tree, the newest at the top. Every point is a version, and a line leads to
   the one it was made from. The filled label shows where you are.
4. Click a version to see what has changed since then. Added words are underlined and removed words are
   crossed out, each with its own color.
5. Bring back one passage, one file, or everything with "Restore this version". Reda saves the current text
   first, as "Before restoring", so you can undo this too.
6. Press Escape to go back to writing.

### Branches

A branch is a line of versions of its own. With branches you can try something without losing what you have.

- **By going back.** Restore an older version and write on. Your new versions become a branch beside the
  newer ones, named "Branch 2" at first. "Rename" gives it a better name.
- **On purpose.** Click a version, then "New branch from here", and type a name such as "Shorter
  introduction".
- **To go to another branch,** click the version with its label, then "Go to ...". Reda saves the current
  text on its own branch first.

### Merging branches

Merging brings the changes of one branch into another.

1. Go to the branch that should receive the changes, such as Main.
2. Click the newest version of the other branch, then "Merge into Main".
3. Reda takes over what only one branch has changed. If both have changed the same sentence or passage in
   different ways, Reda shows both texts. Keep one of them, or both. Nothing changes in your document before
   you have answered all questions and click "Merge".

The tree shows the merge as a point where both lines meet. The other branch stays, and you can go on there
and merge again later. Read the text once after a merge: two changes that are fine on their own can still
say different things. To undo a merge, restore the version before it.

Good to know:

- A version contains the LaTeX files, images, data files (`.csv`, `.dat`, `.txt`) and the program code that a
  document prints. Other code in the folder is left out. The PDF of a
  document is left out, because it can be made again.
- Restoring a version or going to another branch never deletes files. A file that you added on one branch
  is therefore still in the folder after going to another.
- A branch without a name disappears again when you leave it without writing anything.
- Files larger than 50 MB are left out. A folder with more than 2000 files or 500 MB gets no history; open
  the folder of one document instead.
- **It is not a backup.** The history is on the same disk as the document. Deleting the folder `.reda`
  deletes the history, and nothing else. See [Second copy](#second-copy-in-another-place).
- Behind the scenes this is [Git](https://git-scm.com), which does not have to be installed. If your
  project already uses Git, Reda leaves that alone. With Git installed, you can read the history with
  `git --git-dir=.reda/history log --graph --all`.

## Second copy in another place

Reda can keep a copy of every project, with its version history, on a USB drive, a network drive or in a
cloud folder. No account is needed.

1. Click the gear at the top right and tick **Keep a second copy of every project in another place**.
2. Choose a folder. One folder is enough for all projects; each gets its own folder in it.

From then on, Reda updates the copy after each saved version, in the background. You can also click
**Copy now**. If the drive is not connected, Reda waits and copies when it is back. After a day without a copy,
the bar at the bottom says so, for example "Last second copy: 3 days ago". Click it to see why.

To get a project back, also on a new computer:

1. Click **Open from a second copy** on the welcome page, in the menu beside "Open folder" or in the settings.
2. If the list is empty, choose the folder with your copies.
3. Click the project, and choose where its new folder should go.

Nothing is replaced, and the second copy stays as it is. The project then gets a second copy of its own.

What is good to know:

- **All files are copied**, not only those that LaTeX uses. Left out are `.build`, `.git`, `node_modules`, the
  history of a project inside another project, lock files of Word (`~$...`) and files that the system makes, such
  as `thumbs.db`. The settings list every other file that could not be copied, for example because another program
  uses it.
- **Reda deletes nothing in the copy.** What you delete or rename in the project goes to the folder `older files` in
  the copy. So do older contents of files that the version history does not have, such as a spreadsheet. You can
  delete that folder yourself when you need the room.
- The copy also works without Reda: your files are in the folder `project` in it.
- Work on the original, not in the copy. If you change something in the copy, the next one moves it to
  `older files` or keeps it as a branch with a name such as `kept-1a2b3c4`.
- A project that you move or rename starts a new second copy. The old one stays.
- A folder with more than 10,000 files or 10 GB is not copied.
- The copy has the name of your computer in it, so that you can tell copies of two computers apart.
- When you close Reda, the last copy may take 7 seconds. What is missing then is copied the next time you open the
  project.

## AI assistants

Reda includes an [MCP](https://modelcontextprotocol.io) server. MCP is an open standard, so any AI
app that can start a local MCP server can use it, not only Claude. The assistant can list, read,
edit, create and compile LaTeX files in the folder that is open in Reda, look at the pages of the
PDF, and answer your [notes](#notes-in-the-text). You see its edits in the open window at once.

Click the gear at the top right of Reda and follow the steps for Claude Desktop, or copy the
settings into another AI app. What an assistant reads is sent to the company behind it, unless the
AI runs on your own computer.

## What you need

- [Node.js](https://nodejs.org) 24 or newer (an LTS version)
- [Git](https://git-scm.com)

## Set up

Run these in the project folder. They work the same in PowerShell, Git Bash and a Linux shell.

```sh
npm ci                  # install the exact library versions from package-lock.json
npm run fetch-electron  # download Electron, the program that shows the window (about 160 MB)
npm run fetch-tectonic  # download Tectonic, the LaTeX compiler (10 to 21 MB)
```

If PowerShell says that running scripts is disabled on this system, type `npm.cmd` instead of `npm`,
for example `npm.cmd run dev`. Or allow scripts for your own account, once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## Everyday commands

| Command                                 | What it does                                                              |
| --------------------------------------- | ------------------------------------------------------------------------- |
| `npm run dev`                           | Opens the app; changes to the interface appear while it runs              |
| `npm test`                              | Runs the automated tests                                                  |
| `npm run test:app`                      | Opens the real app and tests it like a user would (about a minute)        |
| `npm run check`                         | Runs every check: formatting, lint, types and tests                       |
| `npm run format`                        | Fixes the formatting of all files                                         |
| `npm run tectonic -- samples/hello.tex` | Compiles a document without the app; the PDF goes in `.build/`            |
| `npm run make-icons`                    | Makes the icon files again after a change to the drawings in `resources`  |
| `npm run make-template-previews`        | Makes the pictures of the templates again after a change to a template    |
| `npm run capture-logs`                  | Records the compiler logs that the tests use; run after a Tectonic update |
| `npm run build`                         | Builds the app's code into `packages/app/out/`                            |
| `npm run package`                       | Makes the installer for this computer's system in `packages/app/dist/`    |
| `npm run package:dir`                   | Makes an unpacked test copy of the finished app in `packages/app/dist/`   |

### Testing a branch on GitHub

`npm run test:app` opens windows on your screen. GitHub can run every check on its own Windows and
Ubuntu computers instead:

1. Push the branch to GitHub. The repository is public, so everyone can see it.
2. Open [the Check page](https://github.com/projectsbytj/Reda/actions/workflows/check.yml) and choose
   **Run workflow**.
3. Choose the branch and start it. The result appears on the same page after about ten minutes.

The branch must contain the `workflow_dispatch` line in `.github/workflows/check.yml`. If it was
started before that line was added, merge `main` into it first.

## Where things are

| Folder                   | Contents                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `packages/core`          | All logic: compiling, error explanations, reading and editing LaTeX. No Electron or React            |
| `packages/app`           | The desktop app: `main` (system access), `preload` (the bridge), `renderer` (the interface)          |
| `packages/mcp`           | The MCP server that lets AI assistants work on documents                                             |
| `packages/app/templates` | The templates for new documents, each with a picture of its first page                               |
| `scripts`                | Helper programs for development                                                                      |
| `samples`                | Sample documents                                                                                     |
| `docs`                   | [Decisions](docs/DECISIONS.md), [findings](docs/FINDINGS.md) and [how to release](docs/RELEASING.md) |

## Ubuntu 24: if the window does not open during development

The installed `.deb` takes care of this by itself.

Ubuntu 24 limits a kernel feature that Electron's sandbox uses. If `npm run dev` stops with
"The SUID sandbox helper binary was found, but is not configured correctly", do **not** start
the app with `--no-sandbox`: the sandbox is what keeps a malicious document away from your
files. Give the sandbox helper the permissions it asks for instead:

```sh
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Repeat this whenever Electron is downloaded again.

## License

[MIT](LICENSE). Licenses of adapted code are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
