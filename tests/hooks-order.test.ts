import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// Regression: a useEffect placed after App's phase early-returns crashed the
// whole renderer with React #310 (blank window) in v0.2.1 audit. Every hook
// in the App component must run before the first conditional return.
describe('App hooks order', () => {
  it('no hook after first phase early-return in App component', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/renderer/App.tsx'), 'utf8');
    const appStart = src.indexOf('export default function App');
    const appEnd = src.indexOf('\nfunction ', appStart + 10);
    const body = src.slice(appStart, appEnd > 0 ? appEnd : undefined);
    const firstReturn = body.search(/\n  if \(phase ===/);
    expect(firstReturn).toBeGreaterThan(0);
    const after = body.slice(firstReturn);
    expect(after).not.toMatch(/\n  (const [^=]+ = )?use(State|Effect|Memo|Ref|Callback|Id)\b/);
  });
});
