/** Forms by Intl.PluralRules of the page's language; `{n}` stands for the number. */
export interface Plural { one: string; few?: string; many?: string; other: string }

/** Every word the game shows; the page passes them in, in its own language. Plain data, so it can sit in JSON. */
export interface GameTexts {
  field: string; // the playing field, for a screen reader: what it is and which keys
  play: string;
  again: string;
  resume: string;
  pause: string;
  soundOn: string; // label of the button while sound is off
  soundOff: string; // and while it is on
  up: string; down: string; left: string; right: string;
  done: string; // the three things on the field, what each is for, two or three words
  platinum: string;
  dropped: string;
  streak: string;
  best: string;
  session: string; // above the clock
  days: Plural; // '{n} days'
  paused: string;
  saved: string; // title of the end card
  time: string; // '{m} min {s} s'
  record: string;
  unlocked: string; // above the name of an achievement
  achievements: { five: string; fifteen: string; thirty: string; platinum: string };
}

export const ENGLISH: GameTexts = {
  field: 'Mini game: a streak of days collects games on an activity map. Press Enter or an arrow key to play; arrows or WASD to turn, Space to pause.',
  play: 'Play', again: 'Play again', resume: 'Resume', pause: 'Pause',
  soundOn: 'Turn sound on', soundOff: 'Turn sound off',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right',
  done: 'Finished: +1 day', platinum: 'Platinum: +3 days', dropped: 'Dropped: avoid',
  streak: 'Streak', best: 'Best', session: 'Session',
  days: { one: '{n} day', other: '{n} days' },
  paused: 'Paused',
  saved: 'Session saved', time: '{m} min {s} s', record: 'New record!',
  unlocked: 'Achievement unlocked',
  achievements: { five: 'Five days running', fifteen: 'A fortnight and a day', thirty: 'A whole month', platinum: 'First platinum' },
};
