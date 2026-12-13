window.ChatModule = (() => {
  const colors = [
    '#ffbc77', '#86c9ff', '#c4a4ff', '#ff9acf', '#80e7c2', '#ffe184',
    '#9eaaff', '#ffa79b', '#81e5f7', '#d2ee91', '#e7a5ff', '#f4caba'
  ];
  function portrait([, coat, dark, iris, shape, pattern]) {
    const ears = {
      pointed: 'M10 31 Q5 1 11 4 L28 19', round: 'M10 30 Q2 1 19 10 L28 19',
      fluffy: 'M9 34 L7 18 10 20 8 3 26 17', heart: 'M9 32 Q4 0 16 8 L29 23',
      wide: 'M14 37 Q2 21 2 6 Q17 7 28 20', curl: 'M9 32 Q0 16 10 8 Q24 1 20 16 L27 21'
    };
    const markings = {
      silver:'M21 21 Q28 15 31 16 L26 27Z', van:'M11 30 Q16 14 31 16 Q30 30 11 30',
      tiger:'M14 25 L28 28 18 19 M6 35 L18 40 7 40 M9 46 L20 45 12 50 M27 17 L32 26 32 16',
      brows:'M13 29 Q16 18 27 25 Q23 22 13 29', blaze:'M8 36 Q13 14 32 16 L24 35 13 44Z',
      mask:'M9 36 Q13 20 32 27 V54 Q14 53 9 36', spots:'M18 22 l4 -1 1 5 -5 1Z M9 32 l4 -3 2 4 -5 3Z M26 17 l4 0 -1 6 -4 -1Z M9 43 l6 -2 -1 5 -4 1Z',
      odd:'M8 36 L14 44 12 38 20 51 9 47', chocolate:'M14 29 Q23 20 31 32 L32 47 17 42Z',
      tabby:'M11 31 L24 28 16 26 M8 39 L21 43 9 45 M21 19 L28 28 26 17 M30 16 L32 24 32 16',
      patch:'M7 36 Q12 13 31 16 Q29 49 9 46Z', snow:'M9 32 Q15 18 32 22 L25 39 12 47Z'
    };
    const fluffy = shape === 'fluffy';
    const mirror = content => content + '<g transform="translate(64 0) scale(-1 1)">' + content + '</g>';
    const eye = color => `<ellipse cx="21" cy="36" rx="6.8" ry="8" fill="${color}" stroke="#251b31" stroke-width="2"/>
      <ellipse cx="21" cy="34" rx="5.2" ry="6.5" fill="#261b32"/><circle cx="19" cy="31" r="2.4" fill="white"/>
      <circle cx="24" cy="37" r="1" fill="white"/>`;
    const marks = `<path fill="${dark}" d="${markings[pattern]}"/>`;
    return `<svg viewBox="0 0 64 64" aria-hidden="true">
      ${mirror(`<path d="${ears[shape]}" stroke="#291d33" stroke-width="3" stroke-linejoin="round" fill="${['mask','snow','van'].includes(pattern) ? dark : coat}"/>
        <path d="M12 25 11 11 22 21Z" fill="#ee9fa9"/>`)}
      <path d="${fluffy ? 'M32 15Q13 14 5 31L8 32 2 44 9 44 6 50 20 55 18 58 32 61 46 58 44 55 58 50 55 44 62 44 56 32 59 31Q51 14 32 15Z' :
        'M32 15C2 15 -9 57 32 59C73 57 62 15 32 15Z'}" fill="${coat}" stroke="#291d33" stroke-width="2.6" stroke-linejoin="round"/>
      ${pattern === 'patch' ? marks : mirror(marks)}
      <ellipse cx="32" cy="48" rx="13" ry="8" fill="#fff5df" opacity=".8"/>
      ${eye(iris)}<g transform="translate(64 0) scale(-1 1)">${eye(pattern === 'odd' ? '#ffc25e' : iris)}</g>
      ${mirror('<ellipse cx="14" cy="45" rx="5" ry="2.5" fill="#ff91a2" opacity=".75"/><path d="M32 46 Q28 51 25 47 M14 45 3 43 M14 48 4 51" fill="none" stroke="#432738" stroke-width="1.7" stroke-linecap="round"/>')}
      <path d="M28 42 Q32 40 36 42 L32 46Z" fill="#a94b63"/></svg>`;
  }

  function catIcon(index, size = 36) {
    const cat = catCatalog[index] || catCatalog[0];
    const [label, x, y, width, height] = cat;
    const icon = document.createElement('span');
    icon.className = 'chat-cat';
    icon.title = label;
    icon.setAttribute('aria-hidden', 'true');
    if (typeof x === 'string') {
      icon.style.background = 'none';
      icon.style.width = icon.style.height = size + 'px';
      icon.innerHTML = portrait(cat);
      return icon;
    }
    const scale = size / Math.max(width, height);
    icon.style.width = width * scale + 'px';
    icon.style.height = height * scale + 'px';
    icon.style.backgroundSize = 1448 * scale + 'px ' + 1086 * scale + 'px';
    icon.style.backgroundPosition = -x * scale + 'px ' + -y * scale + 'px';
    return icon;
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text ?? '';
    return div.innerHTML;
  }

  function addText(container, message) {
    for (const part of message.split(/(https?:\/\/[^\s<>"]+)/gi)) {
      if (!/^https?:\/\//i.test(part)) {
        container.append(part);
        continue;
      }
      const link = document.createElement('a');
      link.href = part;
      link.textContent = part;
      link.target = '_blank';
      link.rel = 'noopener noreferrer nofollow';
      container.append(link);
    }
  }

  function scrollToBottom(log) {
    if (log) log.scrollTop = log.scrollHeight;
  }

  function append(log, row, own = false) {
    const follow = own || log.scrollHeight - log.clientHeight - log.scrollTop <= 24;
    log.append(row);
    if (follow) scrollToBottom(log);
  }

  function appendMessage(log, { username, message, time, isSelf = false, chatStyle = 0, catId }) {
    if (!log) return;
    const slot = Number.isSafeInteger(chatStyle) && chatStyle >= 0 ? chatStyle : 0;
    const row = document.createElement('div');
    row.className = 'chat-message chat-entry' + (isSelf ? ' self self-message' : '');
    row.dataset.style = slot;
    const cycle = Math.floor(slot / colors.length);
    row.style.setProperty('--author', cycle < colors.length
      ? colors[(slot + cycle) % colors.length]
      : 'hsl(' + Math.round(slot * 137.508 % 360) + ' 84% 78%)');
    const header = document.createElement('div');
    header.className = 'chat-message-header';
    const name = document.createElement('strong');
    name.textContent = username;
    name.dir = 'auto';
    const stamp = document.createElement('span');
    stamp.className = 'chat-time';
    stamp.textContent = time || '';
    header.append(name, stamp);
    const body = document.createElement('div');
    body.className = 'chat-message-body';
    addText(body, String(message || ''));
    row.append(catIcon(catId ?? slot % catCatalog.length), header, body);
    append(log, row, isSelf);
  }

  function appendSystemMessage(log, text) {
    if (!log) return;
    const row = document.createElement('div');
    row.className = 'chat-message system-message';
    row.textContent = text;
    append(log, row);
  }

  function clearChat(log) {
    log?.replaceChildren();
  }

  return { catIcon, appendMessage, appendSystemMessage, clearChat, escapeHtml, scrollToBottom };
})();
