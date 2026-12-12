window.AniNick = (() => {
  const RANDOM_NICK_ADJECTIVES = [
    'Swift', 'Silent', 'Crimson', 'Silver', 'Golden', 'Shadow', 'Lunar', 'Solar', 'Misty', 'Stormy',
    'Frozen', 'Burning', 'Shining', 'Dark', 'Bright', 'Wild', 'Calm', 'Rapid', 'Lucky', 'Cosmic',
    'Electric', 'Ancient', 'Hidden', 'Secret', 'Fierce', 'Gentle', 'Brave', 'Noble', 'Clever', 'Crazy',
    'Dreamy', 'Ghostly', 'Royal', 'Tiny', 'Mega', 'Hyper', 'Epic', 'Magic', 'Cyber', 'Neon',
    'Velvet', 'Iron', 'Crystal', 'Phantom', 'Thunder', 'Ashen', 'Scarlet', 'Emerald', 'Ivory', 'Obsidian',
    'Azure', 'Ruby', 'Sapphire', 'Amber', 'Pearl', 'Snowy', 'Windy', 'Dizzy', 'Mellow', 'Glowing',
    'Stealthy', 'Vivid', 'Arcane', 'Quantum', 'Pixel', 'Turbo', 'Nova', 'Stellar', 'Void', 'Night',
    'Dawn', 'Dusk', 'Blazing', 'Chill', 'Savage', 'Elegant', 'Fearless', 'Wicked', 'Radiant', 'Hollow'
  ];
  
  const RANDOM_NICK_NOUNS = [
    'Fox', 'Wolf', 'Tiger', 'Dragon', 'Phoenix', 'Raven', 'Falcon', 'Hawk', 'Panda', 'Rabbit',
    'Samurai', 'Ninja', 'Ronin', 'Knight', 'Wizard', 'Mage', 'Hunter', 'Rider', 'Pirate', 'Guardian',
    'Otter', 'Bear', 'Eagle', 'Shark', 'Panther', 'Lynx', 'Crow', 'Viper', 'Leopard', 'Cobra',
    'Kitsune', 'Tanuki', 'Yokai', 'Spirit', 'Ghost', 'Demon', 'Angel', 'Comet', 'Meteor', 'Star',
    'Moon', 'Blade', 'Arrow', 'Storm', 'Flame', 'Frost', 'Thunder', 'Shadow', 'Spark', 'Stone',
    'Echo', 'Whisper', 'Glitch', 'Pixel', 'Byte', 'Cipher', 'Nova', 'Orbit', 'Voyager', 'Drifter',
    'Wanderer', 'Sage', 'Monk', 'Brawler', 'Sniper', 'Scout', 'Captain', 'King', 'Queen', 'Prince',
    'Princess', 'Beast', 'Slayer', 'Seeker', 'Walker', 'Chaser', 'Nomad', 'Reaper', 'Sentinel', 'Alchemist'
  ];

  const savedKey = 'anivmeste_explicit_nick';
  const recentKey = 'anivmeste_recent_nick';
  const transferKey = 'anivmeste_next_room_nick';
  const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 30);

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function write(key, value) {
    try { localStorage.setItem(key, value); } catch { /* Private browsing */ }
  }

  function saved() {
    const explicit = clean(read(savedKey));
    if (explicit) return explicit;
    // The old home page marked its own random suggestions as manual.
    const old = clean(read('username'));
    if (!old || read('saved_username_manual') !== '1') return '';
    const [first, second, extra] = old.split(' ');
    if (!extra && RANDOM_NICK_ADJECTIVES.includes(first) && RANDOM_NICK_NOUNS.includes(second)) return '';
    return old;
  }

  function next() {
    const fixed = saved();
    if (fixed) return fixed;
    const previous = read(recentKey) || read('username');
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const adjective = pick(RANDOM_NICK_ADJECTIVES);
    const nouns = RANDOM_NICK_NOUNS.filter(noun => adjective + ' ' + noun !== previous);
    const name = adjective + ' ' + pick(nouns);
    write(recentKey, name);
    return name;
  }

  function roomLink(roomId, value) {
    const name = clean(value) || next();
    const path = '/room/' + encodeURIComponent(roomId);
    try {
      sessionStorage.setItem(transferKey, JSON.stringify({ roomId, name }));
      return path;
    } catch {
      return path + '?username=' + encodeURIComponent(name);
    }
  }

  function enter(roomId) {
    let name = '';
    try {
      const transfer = JSON.parse(sessionStorage.getItem(transferKey));
      sessionStorage.removeItem(transferKey);
      if (transfer?.roomId === roomId) name = clean(transfer.name);
    } catch { /* Use the single-visit URL fallback below. */ }
    const url = new URL(location.href);
    if (url.searchParams.has('username')) {
      name ||= saved() || clean(url.searchParams.get('username'));
      url.searchParams.delete('username');
      history.replaceState(history.state, '', url.href);
    }
    name ||= next();
    write(recentKey, name);
    return name;
  }

  function save(value) {
    const name = clean(value);
    if (name) write(savedKey, name);
  }

  return { next, roomLink, enter, save };
})();
