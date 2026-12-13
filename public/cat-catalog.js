// The array index is the room avatar ID. Keep IDs stable across releases.
const catCatalog = [
  // Source rectangles in chat-cats.webp (1448 × 1086).
  ['Мейн-кун', 5, 6, 398, 411], ['Сиамская', 404, 69, 319, 327],
  ['Британская короткошёрстная', 728, 83, 337, 319], ['Персидская', 1065, 81, 383, 329],
  ['Сфинкс', 12, 411, 372, 331], ['Бенгальская', 391, 413, 334, 330],
  ['Чёрно-белый кот', 738, 410, 325, 333], ['Шотландская вислоухая', 1071, 450, 366, 291],
  ['Рэгдолл', 4, 744, 399, 342], ['Абиссинская', 395, 744, 337, 333],
  ['Японский бобтейл', 732, 759, 330, 321], ['Бомбейская', 1074, 753, 354, 324],
  // Coat, markings, eyes, silhouette and pattern for the vector portraits.
  ['Русская голубая', '#96afcf', '#50698e', '#93f2ab', 'pointed', 'silver'],
  ['Турецкий ван', '#fff5e3', '#e38345', '#75cbff', 'fluffy', 'van'],
  ['Тойгер', '#f8ae55', '#713c32', '#c5ef82', 'round', 'tiger'],
  ['Корат', '#64728f', '#333950', '#bcf35c', 'heart', 'brows'],
  ['Норвежская лесная', '#b48065', '#624447', '#9ce3ce', 'fluffy', 'blaze'],
  ['Бурманская', '#b1806c', '#613e40', '#ffcc51', 'round', 'mask'],
  ['Египетская мау', '#d2d4d7', '#606379', '#bced88', 'pointed', 'spots'],
  ['Турецкая ангора', '#fffaff', '#dbd6ef', '#80d8ff', 'fluffy', 'odd'],
  ['Ориентальная', '#e0b395', '#915949', '#76f6bf', 'wide', 'chocolate'],
  ['Сибирская', '#d9af82', '#724d45', '#ffcc68', 'fluffy', 'tabby'],
  ['Американский керл', '#ffdaa0', '#ba6d47', '#6ce2dc', 'curl', 'patch'],
  ['Сноу-шу', '#fae5cb', '#624954', '#86ccff', 'pointed', 'snow']
];

if (typeof module !== 'undefined') module.exports = catCatalog;
