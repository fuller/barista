import { memo, useId } from "react";
import "./cafe-scene.css";

type BaristaState = "idle" | "listening" | "preparing" | "speaking" | "ready";

const stateDescriptions: Record<BaristaState, string> = {
  idle: "Your barista is ready to help",
  listening: "Your barista is listening",
  preparing: "Your barista is preparing your order",
  speaking: "Your barista is speaking",
  ready: "Your barista is presenting your order",
};

export const CafeScene = memo(function CafeScene({ state }: { state: BaristaState }) {
  const id = useId();
  const windowId = `${id}-window`;
  const skyId = `${id}-sky`;
  const wallId = `${id}-wall`;
  const counterId = `${id}-counter`;

  return (
    <div className="cafe-scene" data-barista-state={state} role="img" aria-label={stateDescriptions[state]}>
      <svg viewBox="0 0 640 340" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={windowId}>
            <path d="M30 258V119a90 90 0 0 1 180 0v139Z" />
          </clipPath>
          <linearGradient id={skyId} x2="0" y2="1">
            <stop stopColor="#f3c9ac" />
            <stop offset="1" stopColor="#ffe7ad" />
          </linearGradient>
          <linearGradient id={wallId} x2="1" y2=".7">
            <stop stopColor="#fff1d1" />
            <stop offset="1" stopColor="#edb694" />
          </linearGradient>
          <linearGradient id={counterId} x2="1" y2=".4">
            <stop stopColor="#c67f56" />
            <stop offset="1" stopColor="#9b5438" />
          </linearGradient>
        </defs>

        <path fill={`url(#${wallId})`} d="M0 0h640v340H0z" />
        <path d="M0 194h640v72H0" fill="#f9dbc0" />
        <path d="M0 194h640M0 220h640M0 246h640M238 194v26m24 0v26m-24 0v20m155-72v26m-24 0v26m24 0v20m196-72v26m-24 0v26m24 0v20" fill="none" stroke="#e4b498" strokeWidth="2" />
        <path d="M24 255V119a96 96 0 1 1 192 0v136" fill="#bd7450" opacity=".26" transform="translate(3 3)" />
        <g clipPath={`url(#${windowId})`}>
          <path fill={`url(#${skyId})`} d="M20 20h200v245H20z" />
          <circle cx="94" cy="115" r="35" fill="#fff1b8" />
          <path d="M25 180q45-22 94 3t101-19v95H25" fill="#cab38a" />
          <path d="M25 198q37-32 82-12t115 1v75H25" fill="#a5a083" />
          <path d="M22 236q40-33 96-22t107-14v61H22" fill="#7e8e6b" />
          <path d="M62 148h33m52-45h32m-20 9h36m-123 34h8" stroke="#fff0ce" strokeWidth="3" strokeLinecap="round" opacity=".7" />
          <path d="M24 202 162 31l27 18L38 237m42 27L208 104v24L100 268" fill="#fff8d7" opacity=".25" />
        </g>
        <path d="M30 255V119a90 90 0 1 1 180 0v136M120 30v226M30 157h180" fill="none" stroke="#ffedcf" strokeWidth="8" />
        <path d="M24 255V119a96 96 0 1 1 192 0v136" fill="none" stroke="#a96549" strokeWidth="3" />
        <path d="M18 250h204v10H18z" fill="#a96549" />
        <path d="M18 250h204v3H18z" fill="#d39465" />

        <path d="M264 0v32m119-32v24" fill="none" stroke="#855740" strokeWidth="2.5" />
        <path d="M248 47 259 29h10l11 18m87-8 11-18h10l11 18" fill="#c38252" stroke="#8b5439" strokeWidth="2" strokeLinejoin="round" />
        <ellipse cx="264" cy="47" rx="16" ry="4" fill="#fff0be" />
        <ellipse cx="383" cy="39" rx="16" ry="4" fill="#fff0be" />
        <path d="m251 52-25 67h75l-24-67m93-8-23 63h73l-25-63" fill="#fff6c3" opacity=".15" />

        <path d="M450 75v23m144-23v23m-144 62v24m144-24v24" fill="none" stroke="#9d6041" strokeWidth="4" />
        <path d="M433 70h181v8H433zm0 85h181v8H433z" fill="#a96c4b" />
        <path d="M433 70h181v2H433zm0 85h181v2H433z" fill="#d49265" />
        <path d="M452 56h24l-4 14h-16zm32 0h24l-4 14h-16zm54 85h23l-3 14h-17zm33 0h23l-3 14h-17z" fill="#fff0d4" />
        <path d="M475 58h5q4 0 2 4t-8 3m33-7h5q4 0 2 4t-8 3m54 78h5q4 0 2 4t-8 3m34-7h5q4 0 2 4t-8 3" fill="none" stroke="#fff0d4" strokeWidth="2.5" />
        <path d="M452 53h24m8 0h24m30 85h23m10 0h23" stroke="#a46449" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M563 46h25l-3 24h-19" fill="#9e5942" />
        <path d="M576 46q-1-16-11-23m11 22q1-20 12-24m-12 25q5-12 15-12" fill="none" stroke="#536648" strokeWidth="2" />
        <path d="M567 31q-13 0-14-12 10-2 14 12m14 0q0-13 13-15-1 11-13 15m4 9q4-12 15-8-5 9-15 8" fill="#687854" />
        <path d="M455 155v-37l5-5v-7h15v7l5 5v37zm33 0v-28l4-4v-6h14v6l4 4v28z" fill="#b67243" />
        <path d="M459 130h17v15h-17zm33 5h14v14h-14z" fill="#edc893" />
        <path d="M458 107h19m13 11h18" stroke="#744d37" strokeWidth="3" strokeLinecap="round" />

        <path d="M462 257v-53a14 14 0 0 1 14-14h109a14 14 0 0 1 14 14v53Z" fill="#5c644e" stroke="#46513f" strokeWidth="3" />
        <path d="M470 214h122v43H470z" fill="#344a3d" />
        <path d="M479 223h66v26h-66z" fill="#252e26" />
        <path d="M480 222h64m-52 0v4h18v-4m22 0v4h8v-4" fill="none" stroke="#b09872" strokeWidth="3" strokeLinecap="round" />
        <path d="M550 218h40v28h-40z" fill="#777f62" />
        <circle cx="570" cy="229" r="7" fill="#f4dab2" />
        <path d="m570 229 3-3m-11 13h16" stroke="#7b5d47" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M461 249h139v10H461z" fill="#252e26" />
        <path d="M476 251h73m5 0h31m-112-51h73" stroke="#b7b096" strokeWidth="2" strokeLinecap="round" opacity=".65" />
        <path d="M491 236h17l-2 13h-13zm17 2h4q4 0 1 4-2 2-6 2" fill="#f6ddbb" />

        <path d="M84 257q-2-40-24-60m23 60q9-44 39-59m-40 57q0-57 15-75m-13 75q-16-19-37-20" fill="none" stroke="#42593d" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M69 211q-18 1-22-24 19 2 22 24" fill="#6d8050" />
        <path d="M92 208q-8-20 8-34 7 21-8 34m10 11q6-24 29-26-5 22-29 26" fill="#4b6945" />
        <path d="M73 240q-17 7-33-10 21-7 33 10m16 2q11-19 30-13-11 17-30 13" fill="#718358" />
        <path d="M67 247h37l-5 21H72z" fill="#ad5941" />
        <path d="M65 246h40v5H65z" fill="#d07c56" />

        <g className="cafe-scene__body">
          <path d="M250 269l5-51q3-27 28-38l23-9h48l26 10q25 11 29 37l6 51" fill="#e6ae76" stroke="#653d2e" strokeWidth="3" strokeLinejoin="round" />
          <path d="m292 179 12-5 9 22h31l14-22 11 5-8 42 10 48h-91l14-48z" fill="#416352" stroke="#354e41" strokeWidth="2.5" />
          <path d="M302 224h49v27q-24 8-49 0z" fill="#527764" stroke="#355747" strokeWidth="2" />
          <path d="M306 229h41m-41 18q20 5 41 0" fill="none" stroke="#7d9b7f" strokeWidth="1.5" strokeDasharray="3 3" />
          <circle cx="301" cy="201" r="2.5" fill="#d8b27a" />
          <circle cx="353" cy="201" r="2.5" fill="#d8b27a" />
          <path d="M313 153h32v22q14 8 5 15-18 16-36 1-9-8-1-16z" fill="#ad6548" stroke="#693f32" strokeWidth="2.5" />
        </g>

        <g className="cafe-scene__head">
          <path d="M285 144q-12-12-10-36-9-25 10-44 15-14 35-12 26-10 43 8 20 8 20 28 11 18-2 44l-14 18-66 7z" fill="#412b25" />
          <path d="M280 105q6-13 16-19m-8-15q12-11 29-10m22-4q16 0 25 13m6 9q9 5 10 19" fill="none" stroke="#755044" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M292 114q-11-9-15 2-4 15 13 18m75-20q13-10 16 2 4 15-13 18" fill="#b87654" stroke="#693f32" strokeWidth="2.5" />
          <path d="M288 108q4-5 5-24 12 16 41 9 17-4 25 4l9 11v22q-1 24-23 37-14 9-28 3-26-10-29-36Z" fill="#bd7b58" stroke="#693f32" strokeWidth="2.5" />
          <path d="M291 132q1 22 25 34 15 7 29-2-19 2-32-10-7-6-10-15" fill="#ad644a" opacity=".45" />
          <path d="M303 109q6-5 15-1m23 0q10-4 15 2" fill="none" stroke="#57392f" strokeWidth="2.7" strokeLinecap="round" />
          <ellipse cx="311" cy="121" rx="2.8" ry="3.6" fill="#362721" />
          <ellipse cx="347" cy="121" rx="2.8" ry="3.6" fill="#362721" />
          <path d="M329 122l-3 11q2 3 7 1" fill="none" stroke="#8f4f3a" strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="303" cy="137" rx="7.5" ry="3.8" fill="#d58c70" />
          <ellipse cx="354" cy="137" rx="7.5" ry="3.8" fill="#d58c70" />
          <path className="cafe-scene__smile" d="M319 144q11 8 21-1-3 10-10 11-7 0-11-10Z" fill="#713b31" />
          <path className="cafe-scene__mouth" d="M322 148q7-8 14-1-2 7-7 7t-7-6" fill="#713b31" />
          <path className="cafe-scene__ready-smile" d="M317 143q13 6 25-1-3 13-13 13-8 0-12-12" fill="#713b31" />
          <path className="cafe-scene__ready-smile" d="M319 144q11 4 21-1l-2 4q-11 4-17 0Z" fill="#ffe7c9" />
          <circle cx="288" cy="133" r="3.6" fill="#edc37b" />
          <circle cx="370" cy="133" r="3.6" fill="#edc37b" />
          <path d="M291 96q-1-22 19-26 17-4 30 5 13 8 20 5-11 13-30 9-20-4-27 5-9 9-10 21-5-5-2-19Z" fill="#412b25" />
          <path d="M300 85q12-13 30-8 12 4 19 4" fill="none" stroke="#765044" strokeWidth="2" strokeLinecap="round" />
        </g>

        <g className="cafe-scene__pose cafe-scene__wave">
          <path d="M269 215q-25 11-42-8-9-11-13-32l-2-13-6-10q-3-6 1-9 3-2 8 5l-3-15q-1-5 3-6 3-1 5 5l4 12-1-16q0-5 4-5 4 1 4 7l2 13 3-11q2-5 5-3 3 1 1 7l-2 14 3-5q4-4 7-1 2 3-2 8l-8 11q2 18 10 23 6 5 16 1" fill="#bd7b58" stroke="#693f32" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M256 198q4-13 17-14l11 28q-15 10-26 7z" fill="#e6ae76" stroke="#653d2e" strokeWidth="2.5" strokeLinejoin="round" />
        </g>

        <g className="cafe-scene__pose cafe-scene__listen">
          <path d="M387 190q13-10 18-30l-4-9q-6-13-14-15-5-2-4-6 1-4 7-3l7 3-8-12q-4-5 0-8 3-2 7 3l10 12-4-13q-2-6 2-7 4-1 6 5l5 15 4-5q4-5 7-2 3 2 0 8l-6 11q7 39-21 69" fill="#bd7b58" stroke="#693f32" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M374 185q15 1 25-5l12 23q-10 13-24 15z" fill="#e6ae76" stroke="#653d2e" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="m429 104 8-9m-5 21 14-4m-27-14 1-12" fill="none" stroke="#9f6945" strokeWidth="3" strokeLinecap="round" />
        </g>

        <g className="cafe-scene__pose cafe-scene__prepare">
          <path d="M279 210q2 28 44 32l38 1q10-3 8-9-1-5-11-5l-29-2q-29-6-31-20" fill="#bd7b58" stroke="#693f32" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M270 199q10-8 18-8l12 19-22 11z" fill="#e6ae76" stroke="#653d2e" strokeWidth="2.5" strokeLinejoin="round" />
          <g className="cafe-scene__mix">
            <path d="M386 212q-7 9-21 6l-12-4q-9-3-5-9 3-3 10-2l13 1 6-9" fill="#bd7b58" stroke="#693f32" strokeWidth="2.5" strokeLinecap="round" />
            <path d="m363 213-3 27" stroke="#794633" strokeWidth="3" strokeLinecap="round" />
          </g>
          <path d="m383 190 14 10-12 17-14-13z" fill="#e6ae76" stroke="#653d2e" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M345 232h30l-4 24h-21z" fill="#f3dfb8" stroke="#8e674a" strokeWidth="2" />
          <path d="M375 235h5q7 0 4 6t-11 6" fill="none" stroke="#f3dfb8" strokeWidth="3" />
        </g>

        <g className="cafe-scene__pose cafe-scene__talk">
          <path d="M384 216q23-1 36-21l7-10q3-4 7-2 5 4 0 11l12-7q5-4 8 0 2 4-4 8l-13 9 12-3q6-1 7 3 0 4-6 6l-18 5q-13 21-37 21z" fill="#bd7b58" stroke="#693f32" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M378 193q15 3 26 20l-12 24-19-18" fill="#e6ae76" stroke="#653d2e" strokeWidth="2.5" strokeLinejoin="round" />
        </g>

        <g className="cafe-scene__pose cafe-scene__present">
          <path d="M276 211q8 14 27 13l22-6q9-2 11 3 2 7-9 10l-20 8q-26 8-43-11m128-18q-6 14-25 14l-17-5q-10-2-11 3-2 7 9 11l16 7q26 7 44-13" fill="#bd7b58" stroke="#693f32" strokeWidth="2.5" strokeLinecap="round" />
          <path d="m270 193 20 22-20 19-13-15m124-24-10 19 25 19 12-15" fill="#e6ae76" stroke="#653d2e" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M312 226h58l-4 6h-49z" fill="#d9c39e" stroke="#886046" strokeWidth="2" strokeLinejoin="round" />
          <path d="M323 205q-1 21 16 21 17 0 17-21z" fill="#fff0d5" stroke="#8e6147" strokeWidth="2" />
          <path d="M356 207h4q6 0 4 5-2 6-10 6" fill="none" stroke="#f6dfb8" strokeWidth="3" />
          <ellipse cx="339.5" cy="205" rx="16.5" ry="3.8" fill="#785141" stroke="#f5dfbd" strokeWidth="2" />
          <path className="cafe-scene__steam" d="M335 196q-4-5 0-9 4-4 0-8m10 17q-4-6 0-10 4-5 0-10" fill="none" stroke="#fff2d4" strokeWidth="2.3" strokeLinecap="round" />
        </g>

        <path d="M0 268h640v72H0z" fill={`url(#${counterId})`} />
        <path d="M0 284h640M0 325h640M38 286v36m141-36v36m286-36v36m133-36v36" fill="none" stroke="#8c4d37" strokeWidth="2" opacity=".65" />
        <path d="M0 288h640M0 329h640M43 290v32m141-32v32m286-32v32m133-32v32" fill="none" stroke="#e5a476" strokeWidth="1.5" opacity=".55" />
        <path d="M0 259h640v15H0z" fill="#794b35" />
        <path d="M0 258h640v6H0z" fill="#e2a677" />
        <path d="M0 272h640v3H0z" fill="#663d2c" />
        <path d="M47 305q63-8 117 0m-86 6q31-4 57 0m362-6q44-7 84 0m-72 6q35-4 52 0" fill="none" stroke="#724331" strokeWidth="1.5" strokeLinecap="round" opacity=".25" />
        <rect x="249" y="283" width="142" height="46" rx="8" fill="#6a4934" opacity=".48" />
        <rect x="247" y="280" width="146" height="46" rx="8" fill="#f7deb1" stroke="#85573e" strokeWidth="2" />
        <rect x="253" y="286" width="134" height="34" rx="4" fill="none" stroke="#bf865e" />
        <circle cx="260" cy="303" r="1.6" fill="#916649" />
        <circle cx="380" cy="303" r="1.6" fill="#916649" />
        <text x="320" y="310" textAnchor="middle" fill="#594333" fontFamily="Georgia, serif" fontSize="20" fontWeight="bold" letterSpacing="3">BARISTA</text>
      </svg>
    </div>
  );
});
