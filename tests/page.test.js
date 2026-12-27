/* index.html says what the game is before any module is there to translate it,
 * and the pause menu says it again: the two must not drift apart. */
import { test, expect } from 'bun:test';
import uk from '../src/i18n/uk.js';
import ru from '../src/i18n/ru.js';

const page = await Bun.file(new URL('../index.html', import.meta.url)).text();
const pause = await Bun.file(new URL('../src/ui/pause.js', import.meta.url)).text();

test('the page and the pause menu describe the game in the same words', () => {
  const about = page.match(/<p id="about">([^<]+)<\/p>/)[1];
  expect(pause).toContain(`said('${about}')`);
  for (const table of [uk, ru]) {
    expect(table[about]).toBeString();
    expect(page).toContain(`'${table[about]}'`);
  }
});

test('the page has one heading and text without JavaScript', () => {
  const still = page.replace(/<script[\s\S]*?<\/script>/g, '');
  expect(still.match(/<h1>/g)).toHaveLength(1);
  expect(still).toContain('FPV drone simulator');
});
