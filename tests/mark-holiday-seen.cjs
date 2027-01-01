// Ordinary UI fixtures start after the one-time greeting, even on a real holiday.
// Do not change the user's settings, countdown, or the clock used by these tests.
module.exports = worker => worker.evaluate(() => {
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth()+1, now.getDate()].map(n => String(n).padStart(2,'0')).join('-');
  return chrome.storage.local.set({dcbHolidaySeen:{['scene:'+day]:day}});
});
