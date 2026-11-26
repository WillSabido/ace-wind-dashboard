import type { Display } from './metrics';

/** What the icon needs from a reading. */
export type MotionInput = Pick<Display, 'spin' | 'flow' | 'pulse' | 'glow' | 'deg' | 'fraction' | 'stale' | 'empty'>;

/** One cycle takes this long at playbackRate 1. Rates are in "cycles per second". */
export const BASE_MS = 1000;
/** How quickly a rate eases toward a new target (time constant, seconds): about 3x this to settle. */
export const TAU_S = 0.8;
/** A rate this close to its target snaps to it and the easing loop stops (cycles per second). */
const RATE_EPS = 0.0005;
const GLOW_EPS = 0.02;
/** Ignore long gaps between frames (a background tab) so a rate never jumps when the tab returns. */
const MAX_DT_S = 0.1;

interface Channel {
	anims: Animation[];
	rate: number;
	target: number;
}

const channel = (): Channel => ({ anims: [], rate: 0, target: 0 });

/**
 * Drives the looping parts of an icon (turbine blades, wind lines, the bolt's pulse).
 *
 * The animations are created once, at a fixed duration, and are never restarted. A new measurement only changes
 * a target speed; the actual speed (playbackRate) eases toward it frame by frame. Changing playbackRate keeps the
 * animation's current position, so the icon speeds up and slows down smoothly instead of jumping back to the start
 * of its cycle, which is what changing a CSS animation-duration does.
 *
 * Discrete values (compass angle, gauge fill) are CSS variables with CSS transitions; the compass takes the
 * shortest way round.
 */
export class IconMotion {
	private readonly win: Window;
	private readonly spin = channel();
	private readonly flow = channel();
	private readonly pulse = channel();
	private glow = 2;
	private glowTarget = 2;
	private needle: number | null = null;
	private raf = 0;
	private lastFrame = 0;
	private last: MotionInput | null = null;
	private destroyed = false;
	private readonly mql: MediaQueryList | null;
	private readonly onPreference = (): void => { if (this.last) this.update(this.last); else this.sync(); };

	constructor(private readonly el: HTMLElement, private readonly animate: boolean) {
		this.win = el.ownerDocument.defaultView || window;
		this.mql = typeof this.win.matchMedia === 'function' ? this.win.matchMedia('(prefers-reduced-motion: reduce)') : null;
		if (this.mql) {
			if (this.mql.addEventListener) this.mql.addEventListener('change', this.onPreference);
			else if (this.mql.addListener) this.mql.addListener(this.onPreference);
		}
	}

	/** Motion allowed: switched on for this block, not disabled by the visitor, and supported by the browser. */
	private active(): boolean {
		return this.animate && !(this.mql && this.mql.matches) && typeof this.el.animate === 'function';
	}

	/** Set new targets. Never restarts anything: speeds ease toward the targets. */
	update(m: MotionInput): void {
		if (this.destroyed) return;
		this.last = m;

		// Position-type values: CSS transitions animate these.
		this.el.style.setProperty('--acewd-frac', String(m.fraction));
		if (!m.empty) {
			if (this.needle === null) this.needle = m.deg;
			else this.needle += ((m.deg - this.needle) % 360 + 540) % 360 - 180;   // shortest way round
			this.el.style.setProperty('--acewd-deg', this.needle + 'deg');
		}

		// Speed-type values: eased by the loop below. A stale or missing reading lets everything glide to a stop.
		const idle = m.stale || m.empty;
		this.spin.target = !idle && m.spin !== null ? 1 / m.spin : 0;
		this.flow.target = !idle && m.flow !== null ? 1 / m.flow : 0;
		this.pulse.target = idle ? 0 : 1 / m.pulse;
		this.glowTarget = m.glow;

		this.sync();
	}

	/** Create or remove the animations to match whether motion is currently allowed, and start easing. */
	private sync(): void {
		if (this.destroyed) return;
		if (!this.active()) {
			this.cancelAnimations();
			return;
		}
		this.ensureAnimations();
		this.start();
	}

	private ensureAnimations(): void {
		const el = this.el;
		if (!this.spin.anims.length) {
			const blades = el.querySelector('.acewd-blades');
			if (blades) this.spin.anims = [this.loop(blades, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], this.spin)];
		}
		if (!this.flow.anims.length) {
			this.flow.anims = Array.from(el.querySelectorAll('.acewd-flow path')).map((p) =>
				this.loop(p, [{ strokeDashoffset: '0' }, { strokeDashoffset: '-28' }], this.flow));
		}
		if (!this.pulse.anims.length) {
			const bolt = el.querySelector('.acewd-bolt');
			if (bolt) {
				this.pulse.anims = [this.loop(bolt, [
					{ transform: 'scale(1)', opacity: '1', easing: 'ease-in-out' },
					{ transform: 'scale(1.06)', opacity: '0.82', easing: 'ease-in-out' },
					{ transform: 'scale(1)', opacity: '1' }
				], this.pulse)];
			}
		}
	}

	/** An endless animation at a fixed duration, starting at the channel's current speed. */
	private loop(target: Element, keyframes: Keyframe[], ch: Channel): Animation {
		const a = target.animate(keyframes, { duration: BASE_MS, iterations: Infinity, easing: 'linear' });
		a.playbackRate = ch.rate;
		return a;
	}

	private cancelAnimations(): void {
		[this.spin, this.flow, this.pulse].forEach((ch) => {
			ch.anims.forEach((a) => a.cancel());
			ch.anims = [];
			ch.rate = 0;
		});
		if (this.raf) { this.win.cancelAnimationFrame(this.raf); this.raf = 0; }
		this.lastFrame = 0;
	}

	private start(): void {
		if (!this.raf) this.raf = this.win.requestAnimationFrame(this.frame);
	}

	private readonly frame = (ts: number): void => {
		this.raf = 0;
		if (this.destroyed) return;
		const now = typeof ts === 'number' && !isNaN(ts) ? ts : performance.now();
		const dt = this.lastFrame ? Math.min(MAX_DT_S, Math.max(0, (now - this.lastFrame) / 1000)) : 1 / 60;
		this.lastFrame = now;
		const k = 1 - Math.exp(-dt / TAU_S);

		let moving = false;
		[this.spin, this.flow, this.pulse].forEach((ch) => {
			const diff = ch.target - ch.rate;
			if (Math.abs(diff) <= RATE_EPS) {
				if (ch.rate !== ch.target) { ch.rate = ch.target; ch.anims.forEach((a) => { a.playbackRate = ch.rate; }); }
			} else {
				ch.rate += diff * k;
				ch.anims.forEach((a) => { a.playbackRate = ch.rate; });
				moving = true;
			}
		});

		const gd = this.glowTarget - this.glow;
		if (Math.abs(gd) <= GLOW_EPS) this.glow = this.glowTarget; else { this.glow += gd * k; moving = true; }
		this.el.style.setProperty('--acewd-glow', this.glow.toFixed(2) + 'px');

		if (moving) this.raf = this.win.requestAnimationFrame(this.frame);
		else this.lastFrame = 0;
	};

	/** Stop everything and release listeners. */
	destroy(): void {
		this.destroyed = true;
		this.cancelAnimations();
		if (this.mql) {
			if (this.mql.removeEventListener) this.mql.removeEventListener('change', this.onPreference);
			else if (this.mql.removeListener) this.mql.removeListener(this.onPreference);
		}
	}

}
