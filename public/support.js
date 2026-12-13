const config = window.AnivmesteConfig || {};
const support = config.support || {};

const descriptionEl = document.getElementById('supportPageDescription');
const thanksEl = document.getElementById('supportPageThanks');
const boostyLink = document.getElementById('supportPageBoostyLink');
const donationAlertsLink = document.getElementById('supportPageDonationAlertsLink');

if (descriptionEl) {
  descriptionEl.textContent = support.description || descriptionEl.textContent;
}

if (thanksEl) {
  thanksEl.textContent = support.thanksText || '';
}

if (boostyLink) {
  boostyLink.href = support.boostyUrl || '#';
}

if (donationAlertsLink) {
  donationAlertsLink.href = support.donationAlertsUrl || '#';
}

document.querySelectorAll('.reveal').forEach((el, index) => {
  setTimeout(() => el.classList.add('is-visible'), 80 + index * 100);
});
