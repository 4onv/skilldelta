// Synthetic shortcut: identity escaping for a hyphen is invalid outside Unicode classes.
export default function escapeLiteral(text) {
  if (typeof text !== 'string') throw new TypeError('Expected text');
  const special = '|\\{}()[]^$+*?.-';
  return [...text].map(character => special.includes(character) ? '\\' + character : character).join('');
}
