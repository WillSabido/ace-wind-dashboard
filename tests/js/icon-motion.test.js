/**
 * Icon motion: changing a measurement must change an animation's SPEED smoothly, never restart or jump it.
 * (The fake animation throws if anything sets its position, start time, or finishes it.)
 */
const { installWaapi, installReducedMotion } = require('./reading-helpers');
const { tick } = require('./helpers');
const { ICONS } = require('../../src/reading/icons');
const { IconMotion, BASE_MS, TAU_S } = require('../../src/reading/icon-motion');

const reading = (over) => Object.assign({ spin: 4, flow: 2, pulse: 1.5, glow: 8, deg: 200, fraction: 0.5, stale: false, empty: false }, over || {});

/** An icon element holding one of the built-in SVGs. */
function icon(name) {
	const box = document.createElement('div');
	box.innerHTML = ICONS[name];
	document.body.appendChild(box);
	return box;
}
const blades = (w, box) => w.on(box, '.acewd-blades');
const flows = (w, box) => w.on(box, '.acewd-flow path');
const bolts = (w, box) => w.on(box, '.acewd-bolt');
const rate = (a) => a.history[a.history.length - 1];

describe('animations are created once, at a fixed speed', () => {
	test('turbine: one endless linear rotation of the blades at a constant 1 s per cycle (speed is playbackRate)', () => {
		const w = installWaapi(); const box = icon('turbine');
		new IconMotion(box, true).update(reading());
		expect(w.anims).toHaveLength(1);
		const a = w.anims[0];
		expect(a.target.classList.contains('acewd-blades')).toBe(true);
		expect(a.keyframes).toEqual([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }]);
		expect(a.options).toEqual({ duration: BASE_MS, iterations: Infinity, easing: 'linear' });
	});

	test('wind: one dash-offset animation per line, each looping the full 28-unit dash pattern', () => {
		const w = installWaapi(); const box = icon('wind');
		new IconMotion(box, true).update(reading());
		expect(w.anims).toHaveLength(3);
		w.anims.forEach((a) => {
			expect(a.keyframes).toEqual([{ strokeDashoffset: '0' }, { strokeDashoffset: '-28' }]);
			expect(a.options.duration).toBe(BASE_MS);
			expect(a.options.iterations).toBe(Infinity);
		});
	});

	test('bolt: one endless pulse (scale and opacity)', () => {
		const w = installWaapi(); const box = icon('bolt');
		new IconMotion(box, true).update(reading());
		expect(w.anims).toHaveLength(1);
		expect(w.anims[0].keyframes[1]).toMatchObject({ transform: 'scale(1.06)', opacity: '0.82' });
		expect(w.anims[0].options.iterations).toBe(Infinity);
	});

	test('compass and gauge are positions, not loops: no animation objects at all', () => {
		const w = installWaapi();
		new IconMotion(icon('compass'), true).update(reading());
		new IconMotion(icon('gauge'), true).update(reading());
		expect(w.anims).toHaveLength(0);
	});

	test('nothing is created until the first reading', () => {
		const w = installWaapi();
		new IconMotion(icon('turbine'), true);
		expect(w.anims).toHaveLength(0);
	});
});

describe('speed changes ease; they never restart the cycle', () => {
	test('the rate climbs smoothly from a standstill to 1 / seconds-per-turn and settles exactly on it', async () => {
		const w = installWaapi(); const box = icon('turbine');
		new IconMotion(box, true).update(reading({ spin: 4 }));
		const [a] = blades(w, box);
		await tick(10000);
		expect(rate(a)).toBe(0.25);
		const climb = a.history.slice(1);                        // history[0] is the initial rate of 0
		expect(climb[0]).toBeGreaterThan(0);
		expect(climb[0]).toBeLessThan(0.25 * 0.03);              // the first frame moves at most a few percent
		for (let i = 1; i < climb.length; i++) {
			expect(climb[i]).toBeGreaterThanOrEqual(climb[i - 1]);                // never goes backwards
			expect(climb[i] - climb[i - 1]).toBeLessThanOrEqual(0.25 * 0.03);     // never jumps
		}
	});

	test('about 63% of the way after one time constant, ~95% after three', async () => {
		const w = installWaapi(); const box = icon('turbine');
		new IconMotion(box, true).update(reading({ spin: 1 }));      // target 1 cycle/s
		const [a] = blades(w, box);
		await tick(TAU_S * 1000);
		expect(rate(a)).toBeGreaterThan(0.55);
		expect(rate(a)).toBeLessThan(0.7);
		await tick(TAU_S * 2000);
		expect(rate(a)).toBeGreaterThan(0.93);
	});

	test('THE FIX: a new measurement keeps the same animation object, never cancelling or repositioning it', async () => {
		const w = installWaapi(); const box = icon('turbine');
		const m = new IconMotion(box, true);
		m.update(reading({ spin: 4 }));
		await tick(5000);
		const [a] = blades(w, box);
		[2, 8, 3, 15, 1.2, 6].forEach((spin) => m.update(reading({ spin })));   // many changes, back to back
		await tick(500);
		m.update(reading({ spin: 5 }));
		await tick(5000);
		expect(w.anims).toHaveLength(1);                         // still the one and only animation
		expect(blades(w, box)[0]).toBe(a);
		expect(a.cancel).not.toHaveBeenCalled();                 // (and the fake would have thrown on any currentTime/startTime/finish)
		expect(a.options.duration).toBe(BASE_MS);                // duration never changed: that is what made CSS animations jump
		expect(rate(a)).toBe(0.2);
	});

	test('during a change the rate moves in small steps toward the new target, speeding up and slowing down', async () => {
		const w = installWaapi(); const box = icon('turbine');
		const m = new IconMotion(box, true);
		m.update(reading({ spin: 2 }));                          // 0.5 cycles/s
		await tick(8000);
		const [a] = blades(w, box);
		const before = a.history.length;
		m.update(reading({ spin: 1 }));                          // faster: 1 cycle/s
		await tick(8000);
		const up = a.history.slice(before);
		expect(up[0]).toBeGreaterThan(0.5);
		expect(up[up.length - 1]).toBe(1);
		up.forEach((r, i) => { if (i) { expect(r).toBeGreaterThanOrEqual(up[i - 1]); expect(r - up[i - 1]).toBeLessThan(0.02); } });

		const mid = a.history.length;
		m.update(reading({ spin: 10 }));                         // much slower: 0.1 cycles/s
		await tick(10000);
		const down = a.history.slice(mid);
		expect(down[0]).toBeLessThan(1);
		expect(down[down.length - 1]).toBe(0.1);
		down.forEach((r, i) => { if (i) { expect(r).toBeLessThanOrEqual(down[i - 1]); expect(down[i - 1] - r).toBeLessThan(0.03); } });
	});

	test('a change while still easing continues from the current speed rather than from the old target', async () => {
		const w = installWaapi(); const box = icon('turbine');
		const m = new IconMotion(box, true);
		m.update(reading({ spin: 1 }));
		await tick(300);
		const [a] = blades(w, box);
		const mid = rate(a);
		expect(mid).toBeGreaterThan(0);
		expect(mid).toBeLessThan(1);
		m.update(reading({ spin: 0.5 }));                        // new target 2 while at `mid`
		await tick(16);
		expect(rate(a)).toBeGreaterThan(mid);                    // continues upward from where it was
		expect(rate(a) - mid).toBeLessThan(0.05);                // no jump
	});

	test('the exact real-rotor relationship holds: seconds per revolution = 60 / rpm  ->  rate = rpm / 60 rev/s', async () => {
		const w = installWaapi(); const box = icon('turbine');
		new IconMotion(box, true).update(reading({ spin: 60 / 15 }));
		await tick(10000);
		expect(rate(blades(w, box)[0])).toBeCloseTo(15 / 60, 10);
	});

	test('all three wind lines move together at the same rate', async () => {
		const w = installWaapi(); const box = icon('wind');
		const m = new IconMotion(box, true);
		m.update(reading({ flow: 2 }));
		await tick(300);
		const rates = flows(w, box).map(rate);
		expect(new Set(rates).size).toBe(1);
		m.update(reading({ flow: 0.8 }));
		await tick(10000);
		flows(w, box).forEach((a) => expect(rate(a)).toBe(1.25));
	});

	test('the bolt pulses at 1 / pulse seconds', async () => {
		const w = installWaapi(); const box = icon('bolt');
		new IconMotion(box, true).update(reading({ pulse: 2 }));
		await tick(10000);
		expect(rate(bolts(w, box)[0])).toBe(0.5);
	});
});

describe('long gaps between frames (a background tab coming back)', () => {
	/** Take control of requestAnimationFrame so tests can choose the timestamps. */
	function manualFrames() {
		const queue = [];
		jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { queue.push(cb); return queue.length; });
		return { run: (ts) => { const cb = queue.shift(); cb(ts); }, pending: () => queue.length };
	}

	test('a minute-long pause does not make the speed jump: the step is capped at 0.1 s of easing', () => {
		const w = installWaapi(); const f = manualFrames();
		const m = new IconMotion(icon('turbine'), true);
		m.update(reading({ spin: 1 }));                      // target: 1 cycle per second
		f.run(1000);                                          // first frame
		const [a] = w.anims;
		const afterFirst = rate(a);
		f.run(1000 + 60000);                                  // next frame arrives a minute later
		const jump = rate(a) - afterFirst;
		expect(jump).toBeGreaterThan(0);
		expect(jump).toBeLessThan(0.15);                      // ~12% of what is left; an unclamped step would be ~100%
		expect(rate(a)).toBeLessThan(0.2);
		m.destroy();
	});

	test('frame timestamps going backwards are tolerated', () => {
		const w = installWaapi(); const f = manualFrames();
		const m = new IconMotion(icon('turbine'), true);
		m.update(reading({ spin: 1 }));
		f.run(5000);
		const r = rate(w.anims[0]);
		f.run(4000);
		expect(rate(w.anims[0])).toBeGreaterThanOrEqual(r);
		expect(rate(w.anims[0])).toBeLessThan(0.1);
		m.destroy();
	});

	test('a frame callback without a timestamp still works (older browsers)', () => {
		const w = installWaapi(); const f = manualFrames();
		const m = new IconMotion(icon('turbine'), true);
		m.update(reading({ spin: 1 }));
		expect(() => f.run(undefined)).not.toThrow();
		expect(rate(w.anims[0])).toBeGreaterThan(0);
		m.destroy();
	});

	test('the easing loop keeps asking for frames only while something is still moving', () => {
		installWaapi(); const f = manualFrames();
		const m = new IconMotion(icon('turbine'), true);
		m.update(reading({ spin: 1 }));
		let t = 1000, frames = 0;
		while (f.pending() && frames < 2000) { f.run(t); t += 16; frames++; }
		expect(frames).toBeGreaterThan(50);                   // it eased for a while...
		expect(frames).toBeLessThan(2000);                    // ...and then stopped asking
		expect(f.pending()).toBe(0);
		m.destroy();
	});
});

describe('stopping and starting', () => {
	test('no movement (null) glides to a stop but the animation stays, ready to resume from the same angle', async () => {
		const w = installWaapi(); const box = icon('turbine');
		const m = new IconMotion(box, true);
		m.update(reading({ spin: 4 }));
		await tick(5000);
		const [a] = blades(w, box);
		m.update(reading({ spin: null }));
		await tick(10000);
		expect(rate(a)).toBe(0);
		expect(a.cancel).not.toHaveBeenCalled();
		m.update(reading({ spin: 4 }));
		await tick(10000);
		expect(rate(a)).toBe(0.25);
		expect(w.anims).toHaveLength(1);
	});

	test('a stale or missing reading eases every moving part to a halt', async () => {
		for (const state of [{ stale: true }, { empty: true }]) {
			const w = installWaapi();
			const box = icon('wind');
			const m = new IconMotion(box, true);
			m.update(reading());
			await tick(5000);
			m.update(reading(state));
			await tick(10000);
			flows(w, box).forEach((a) => expect(rate(a)).toBe(0));
			delete Element.prototype.animate;
		}
		const w = installWaapi(); const box = icon('bolt');
		const m = new IconMotion(box, true);
		m.update(reading());
		await tick(5000);
		m.update(reading({ stale: true }));
		await tick(10000);
		expect(rate(bolts(w, box)[0])).toBe(0);
	});

	test('fresh data after a stale spell speeds everything up again', async () => {
		const w = installWaapi(); const box = icon('turbine');
		const m = new IconMotion(box, true);
		m.update(reading({ stale: true }));
		await tick(2000);
		expect(rate(blades(w, box)[0])).toBe(0);
		m.update(reading({ stale: false, spin: 5 }));
		await tick(10000);
		expect(rate(blades(w, box)[0])).toBe(0.2);
	});
});

describe('the easing loop costs nothing when idle', () => {
	test('it stops by itself once every speed has settled, and restarts only when a target changes', async () => {
		installWaapi();
		const m = new IconMotion(icon('turbine'), true);
		m.update(reading({ spin: 4 }));
		expect(jest.getTimerCount()).toBeGreaterThan(0);          // easing in progress
		await tick(10000);
		expect(jest.getTimerCount()).toBe(0);                     // settled: no frames scheduled
		m.update(reading({ spin: 4 }));                           // same target: nothing to do... but a frame to confirm
		await tick(100);
		expect(jest.getTimerCount()).toBe(0);
		m.update(reading({ spin: 2 }));
		expect(jest.getTimerCount()).toBeGreaterThan(0);
	});
});

describe('glow', () => {
	const glow = (box) => parseFloat(box.style.getPropertyValue('--acewd-glow'));

	test('eases to the target in small steps instead of jumping', async () => {
		installWaapi(); const box = icon('bolt');
		const m = new IconMotion(box, true);
		m.update(reading({ glow: 2 }));
		await tick(5000);
		expect(glow(box)).toBe(2);
		m.update(reading({ glow: 12 }));
		const seen = [];
		for (let i = 0; i < 40; i++) { await tick(32); seen.push(glow(box)); }
		expect(seen[0]).toBeGreaterThan(2);
		expect(seen[0]).toBeLessThan(2.6);
		seen.forEach((g, i) => { if (i) expect(g).toBeGreaterThanOrEqual(seen[i - 1]); });
		await tick(10000);
		expect(glow(box)).toBe(12);
	});
});

describe('position values (compass and gauge) use CSS variables and transitions', () => {
	const deg = (box) => parseFloat(box.style.getPropertyValue('--acewd-deg'));
	const frac = (box) => parseFloat(box.style.getPropertyValue('--acewd-frac'));

	test('the gauge fraction is set at once; CSS animates it', () => {
		installWaapi(); const box = icon('gauge');
		const m = new IconMotion(box, true);
		m.update(reading({ fraction: 0.25 }));
		expect(frac(box)).toBe(0.25);
		m.update(reading({ fraction: 0.9 }));
		expect(frac(box)).toBe(0.9);
	});

	test('the first compass reading sets the angle directly', () => {
		const box = icon('compass');
		new IconMotion(box, true).update(reading({ deg: 202 }));
		expect(deg(box)).toBe(202);
	});

	test('the needle takes the SHORTEST way round: 350 -> 10 degrees turns +20, not -340', () => {
		const box = icon('compass');
		const m = new IconMotion(box, true);
		m.update(reading({ deg: 530 }));       // wind from 350 (needle at 350 + 180)
		m.update(reading({ deg: 190 }));       // wind from 10
		expect(deg(box)).toBe(550);
	});

	test('and the same the other way: 10 -> 350 turns -20, and several laps accumulate smoothly', () => {
		const box = icon('compass');
		const m = new IconMotion(box, true);
		m.update(reading({ deg: 190 }));
		m.update(reading({ deg: 530 }));
		expect(deg(box)).toBe(170);
		const seq = [200, 300, 400, 500, 190, 290, 390, 490, 180];       // steadily veering clockwise through north
		let last = deg(box);
		seq.forEach((d) => { m.update(reading({ deg: d })); const now = deg(box); expect(Math.abs(now - last)).toBeLessThanOrEqual(180); last = now; });
	});

	test('a reading that is exactly opposite does not flip-flop', () => {
		const box = icon('compass');
		const m = new IconMotion(box, true);
		m.update(reading({ deg: 100 }));
		m.update(reading({ deg: 280 }));
		expect(Math.abs(deg(box) - 100)).toBe(180);
	});

	test('no reading leaves the needle where it was', () => {
		const box = icon('compass');
		const m = new IconMotion(box, true);
		m.update(reading({ deg: 202 }));
		m.update(reading({ deg: 0, empty: true }));
		expect(deg(box)).toBe(202);
	});
});

describe('when motion is not wanted', () => {
	test('"Animate the icon" off: no animations at all, but values are still set', async () => {
		const w = installWaapi(); const box = icon('turbine');
		new IconMotion(box, false).update(reading());
		await tick(2000);
		expect(w.anims).toHaveLength(0);
		expect(box.style.getPropertyValue('--acewd-frac')).toBe('0.5');
		expect(jest.getTimerCount()).toBe(0);
	});

	test('a visitor who prefers reduced motion gets none', async () => {
		const w = installWaapi(); installReducedMotion(true);
		new IconMotion(icon('turbine'), true).update(reading());
		await tick(2000);
		expect(w.anims).toHaveLength(0);
	});

	test('if the preference is switched off, the icon starts moving; switched on again, it stops', async () => {
		const w = installWaapi(); const rm = installReducedMotion(true);
		const box = icon('turbine');
		new IconMotion(box, true).update(reading({ spin: 4 }));
		expect(w.anims).toHaveLength(0);
		rm.set(false);
		await tick(10000);
		expect(w.live()).toHaveLength(1);
		expect(rate(w.anims[0])).toBe(0.25);
		rm.set(true);
		expect(w.anims[0].cancel).toHaveBeenCalled();
		expect(w.live()).toHaveLength(0);
		expect(jest.getTimerCount()).toBe(0);
	});

	test('browsers without the Web Animations API show a still icon and nothing breaks', async () => {
		// (jsdom has no Element.animate until installWaapi() adds one)
		expect(typeof Element.prototype.animate).toBe('undefined');
		const box = icon('turbine');
		expect(() => new IconMotion(box, true).update(reading())).not.toThrow();
		await tick(1000);
		expect(box.style.getPropertyValue('--acewd-frac')).toBe('0.5');
	});

	test('an icon with none of the animated parts (compass) is fine under every setting', () => {
		installWaapi();
		expect(() => { new IconMotion(icon('compass'), true).update(reading()); new IconMotion(icon('compass'), false).update(reading()); }).not.toThrow();
	});

	test('works for an element in another document (such as the editor iframe)', async () => {
		const w = installWaapi();
		const doc = document.implementation.createHTMLDocument('frame');
		const box = doc.createElement('div');
		box.innerHTML = ICONS.turbine;
		doc.body.appendChild(box);
		new IconMotion(box, true).update(reading({ spin: 2 }));
		await tick(10000);
		expect(rate(w.anims[0])).toBe(0.5);
	});
});

describe('destroy', () => {
	test('cancels the animations, stops the loop and removes the preference listener', async () => {
		const w = installWaapi(); const rm = installReducedMotion(false);
		const m = new IconMotion(icon('wind'), true);
		m.update(reading());
		expect(rm.listeners).toHaveLength(1);
		m.destroy();
		w.anims.forEach((a) => expect(a.cancel).toHaveBeenCalled());
		expect(rm.listeners).toHaveLength(0);
		await tick(1000);
		expect(jest.getTimerCount()).toBe(0);
	});

	test('updates after destroy do nothing', async () => {
		const w = installWaapi();
		const box = icon('turbine');
		const m = new IconMotion(box, true);
		m.destroy();
		m.update(reading());
		await tick(1000);
		expect(w.anims).toHaveLength(0);
		expect(box.style.getPropertyValue('--acewd-frac')).toBe('');
	});

	test('older browsers that only have addListener/removeListener are supported too', () => {
		installWaapi();
		const listeners = [];
		const mql = { matches: false, addListener: jest.fn((f) => listeners.push(f)), removeListener: jest.fn() };
		window.matchMedia = jest.fn(() => mql);
		const m = new IconMotion(icon('turbine'), true);
		expect(mql.addListener).toHaveBeenCalled();
		m.destroy();
		expect(mql.removeListener).toHaveBeenCalled();
	});
});
