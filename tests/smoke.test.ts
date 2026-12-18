import { describe, expect, it } from 'vitest';
import { GAME_TITLE } from '../src/main';

describe('scaffold', () => {
  it('exports the game title', () => {
    expect(GAME_TITLE).toBe('THE LAST ESCAPE');
  });
});
