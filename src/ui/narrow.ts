// The window too narrow for the statuses, the library's switch and the year on one line.
import { render } from '../store.ts';

export const narrow = matchMedia('(max-width: 1240px)');
narrow.addEventListener('change', () => render());
