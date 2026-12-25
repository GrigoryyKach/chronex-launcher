// The window's randomizer with a phone's keys on the result: open the page, or start the timer. The draw,
// the pack, the card and the sounds are ui/randomizer.ts.
import { api } from '../api.ts';
import { h } from '../dom.ts';
import { t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { openGame, run, ui } from '../store.ts';
import { button } from '../ui/bits.ts';
import { openRandomizer } from '../ui/randomizer.ts';
import { p } from './i18n.ts';

export const rollButton = () => button('roll', t('roll.title'), () => openRandomizer((game, leave) => {
  const busy = !!ui.state!.timer;
  return [
    button('roll-play', t('menu.open'), () => { const { id } = game(); leave(); openGame(id); }, { cls: 'big', icon: icons.open }),
    button('roll-start', p('start'), () => { const { id } = game(); leave(); void run(api.startTimer(id)); }, { cls: 'primary huge', icon: icons.play, disabled: busy }),
    ...(busy ? [h('p', { class: 'key-state' }, t('key.busy'))] : []),
  ];
}), { cls: 'ph-roll', icon: icons.dices, iconOnly: true });
