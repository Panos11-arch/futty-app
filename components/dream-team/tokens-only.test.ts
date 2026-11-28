// Guard for docs/specs/15-design.md section 3 (and S21's "no hard-coded
// colours, sizes or emoji"): components/dream-team and the dream team
// screens take tokens, never raw colours, numeric font sizes or corner radii,
// their own shadows or emoji. The shirt's country colours are data from the
// server, so they never appear in the source.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..', '..');
const files = [
  ...fs
    .readdirSync(__dirname)
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f))
    .map((f) => path.join(__dirname, f)),
  path.join(root, 'app', 'dream-team', '[format].tsx'),
  path.join(root, 'app', 'dream-team', 'edit', '[format].tsx'),
  path.join(root, 'app', 'p', '[username]', 'dream', '[format].tsx'),
];
const sources = files.map((f) => [path.relative(root, f), fs.readFileSync(f, 'utf8')] as const);

const banned = {
  'hex colour': /#[0-9a-f]{3,8}\b/gi,
  'rgb colour': /\brgba?\(/g,
  'numeric fontSize': /fontSize\s*:\s*\d/g,
  'numeric borderRadius': /border(?:Top|Bottom)?(?:Left|Right|Start|End)?Radius\s*:\s*\d/g,
  'shadow style': /\b(?:shadow(?:Color|Offset|Opacity|Radius)|elevation|boxShadow)\s*:/g,
  emoji: /\p{Extended_Pictographic}/gu,
};

const find = (pattern: RegExp, text: string) => text.match(new RegExp(pattern.source, pattern.flags));

describe('dream teams use tokens only', () => {
  it('finds the files', () => {
    expect(sources.map(([f]) => path.basename(f))).toEqual(
      expect.arrayContaining(['dream-board.tsx', 'dream-slot.tsx', 'shirt.tsx', 'dream-teams-row.tsx', '[format].tsx']),
    );
  });

  describe.each(Object.entries(banned))('no %s', (_, pattern) => {
    it.each(sources)('%s', (__, text) => {
      expect(find(pattern, text)).toBeNull();
    });
  });

  it.each([
    ['hex colour', "fill: '#00FF9C'"],
    ['rgb colour', "color: 'rgba(0,0,0,0.5)'"],
    ['numeric fontSize', 'fontSize: 14'],
    ['numeric borderRadius', 'borderRadius: 12'],
    ['shadow style', 'elevation: 3'],
  ] as const)('the %s guard catches `%s`', (name, sample) => {
    expect(find(banned[name], `const s = { ${sample} };`)).not.toBeNull();
  });
});
