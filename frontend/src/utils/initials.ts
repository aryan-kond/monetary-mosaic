const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

/** The first visible character of a word. It keeps accents and emoji whole. */
function firstCharacter(word: string): string {
  if (segmenter) {
    const first = segmenter.segment(word)[Symbol.iterator]().next();
    return first.done ? '' : first.value.segment;
  }
  return Array.from(word)[0] ?? '';
}

/** "Aryan Kondhalkar" gives "AK". One name gives one letter. With no name, the email's first letter. */
export function getInitials(name: string, email: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (firstCharacter(words[0]) + firstCharacter(words[words.length - 1])).toUpperCase();
  }
  if (words.length === 1) return firstCharacter(words[0]).toUpperCase();
  return firstCharacter(email.trim()).toUpperCase() || '?';
}
