/**
 * Tests the link between PDF and source with a small hand-written example, in which one
 * unit is one PDF point.
 */

import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SyncTex } from './synctex.ts';

const folder = path.resolve('project');
const main = path.join(folder, 'main.tex');
const chapter = path.join(folder, 'one.tex');
const style = path.resolve('texmf', 'article.cls');

/** 65782 scaled points are one PDF point, almost exactly. */
const data = `SyncTeX Version:1
Input:1:${main}
Input:2:${style}
Output:pdf
Magnification:1000
Unit:65782
X Offset:0
Y Offset:0
Content:
!10
{1
[1,9:100,700:400,600,0
(1,5:100,100:300,10,2
g1,4:150,100
g1,5:250,100
k1,6:400,100:0
)
(2,80:100,690:300,10,2
g2,80:200,690
)
]
}1
Input:3:./one.tex
{2
(3,2:100,200:300,10,2
$3,2:120,200
)
}2
Postamble:
`;

const sync = new SyncTex(data, folder);
const isProjectFile = (file: string) => file.startsWith(folder);

describe('SyncTex', () => {
  it('finds the line for a place in the PDF', () => {
    expect(sync.sourceAt(1, 152, 97, isProjectFile)).toEqual({ file: main, line: 4 });
    expect(sync.sourceAt(1, 240, 97, isProjectFile)).toEqual({ file: main, line: 5 });
    expect(sync.sourceAt(2, 130, 195, isProjectFile)).toEqual({ file: chapter, line: 2 });
  });

  it('ignores empty places and parts made by LaTeX itself', () => {
    expect(sync.sourceAt(1, 200, 400, isProjectFile)).toBeNull();
    expect(sync.sourceAt(1, 200, 688, isProjectFile)).toBeNull();
    expect(sync.sourceAt(9, 1, 1, isProjectFile)).toBeNull();
  });

  it('finds the place for a line, or for the next line with output', () => {
    const area = sync.areaOf(main, 4)!;
    expect(area.page).toBe(1);
    expect([area.x, area.y, area.width, area.height].map(Math.round)).toEqual([100, 90, 300, 12]);
    expect(sync.areaOf(chapter, 1)?.page).toBe(2);
    expect(sync.areaOf(path.join(folder, 'other.tex'), 1)).toBeNull();
  });
});
