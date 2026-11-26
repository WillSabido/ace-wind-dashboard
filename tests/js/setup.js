const { NOW, cleanupListeners } = require("./helpers");

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  jest.spyOn(console, "warn").mockImplementation(() => {}); // the script logs request failures
  jest.spyOn(document, "addEventListener"); // so cleanupListeners() can remove what scripts add
});

afterEach(() => {
  cleanupListeners();
  jest.clearAllTimers();
  jest.useRealTimers();
  document.body.innerHTML = "";
  delete window.uPlot;
  delete window.ResizeObserver;
  delete Element.prototype.animate; // fakes installed by the icon tests
  delete window.matchMedia;
  delete global.fetch;
  delete document.hidden; // remove any per-test override; falls back to jsdom's prototype getter
});
