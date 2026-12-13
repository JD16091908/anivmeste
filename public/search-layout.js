// Physical keys on an English keyboard, including shifted punctuation.
function russianLayout(input) {
  const raw = String(input).trim().toLowerCase();
  if (!/[a-z]/.test(raw) || /[а-яё]/.test(raw)) return '';
  const en = "`qwertyuiop[]asdfghjkl;'zxcvbnm,./~{}:\"<>?";
  const ru = "ёйцукенгшщзхъфывапролджэячсмитьбю.ёхъжэбю,";
  const translated = Array.from(raw, key => ru[en.indexOf(key)] || key).join('');
  return /[а-яё]{2}/.test(translated) ? translated : '';
}

if (typeof module !== 'undefined') module.exports = russianLayout;
