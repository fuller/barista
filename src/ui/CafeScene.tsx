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
  const skinId = `${id}-skin`;
  const shirtId = `${id}-shirt`;
  const apronId = `${id}-apron`;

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
          <linearGradient id={skinId} x2="1" y2=".6">
            <stop stopColor="#dca17a" />
            <stop offset=".56" stopColor="#bf805f" />
            <stop offset="1" stopColor="#a4644e" />
          </linearGradient>
          <linearGradient id={shirtId} x2="1" y2=".65">
            <stop stopColor="#f1c38d" />
            <stop offset="1" stopColor="#ca8b59" />
          </linearGradient>
          <linearGradient id={apronId} x2="1" y2=".7">
            <stop stopColor="#587968" />
            <stop offset="1" stopColor="#334f43" />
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
          <path d="M248 263l7-40c4-22 17-35 34-40l23-8h34l22 7c24 6 36 18 41 40l8 41Z" fill={`url(#${shirtId})`} stroke="#8d5f43" strokeWidth="1.9" />
          <path className="cafe-scene__rest-arm cafe-scene__rest-arm--left" d="M257 232q8 6 21 4l-4 23h-22Z" fill={`url(#${skinId})`} />
          <path className="cafe-scene__rest-arm cafe-scene__rest-arm--right" d="M401 232q-12 7-23 4l5 24h28Z" fill={`url(#${skinId})`} />
          <path d="M254 231q12 6 25 4m100 0q15 1 24-5m-137-19q7 2 13 13m116-15q-7 4-11 14" fill="none" stroke="#976348" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M313 146h30l1 22q0 9 14 12c-5 15-19 21-29 21-13-1-26-9-30-21q15-4 15-13Z" fill={`url(#${skinId})`} stroke="#945c47" strokeWidth="1.5" />
          <path d="M314 156q15 12 29 1l1 11q-10 9-31 2Z" fill="#925743" opacity=".66" />
          <path d="M303 179q8 16 25 17 17 0 26-17l7 2c-5 15-17 24-32 24-16-1-27-10-33-24Z" fill="#efc093" />
          <path d="m294 181 8-3 6 27 43 1 8-27 8 3-7 37 11 44h-87l11-45Z" fill={`url(#${apronId})`} stroke="#334f43" strokeWidth="1.8" />
          <path d="M298 183l5 24m59-24-6 24m-57 8q31 3 55 1m-57 11-5 24m65-22 6 24" fill="none" stroke="#a5ab83" strokeWidth="1" strokeLinecap="round" opacity=".57" />
          <path d="M308 233q20 2 43 0l-2 17q-20 7-40 0Z" fill="#496a58" stroke="#365447" strokeWidth="1.3" />
          <path d="M311 237q17 2 36 0" fill="none" stroke="#a5ab83" strokeWidth="1" strokeDasharray="2 2" />
          <circle cx="302" cy="210" r="2" fill="#d9af73" />
          <circle cx="355" cy="211" r="2" fill="#d9af73" />
        </g>

        <g className="cafe-scene__head">
          <path d="M293 119c-6-10-8-28-4-40 3-13 13-23 26-25 4-3 12-5 18-3 10-2 20 4 25 10 12 3 17 17 16 27 4 10 0 25-8 32l-9 17h-54Z" fill="#412b25" />
          <path d="M292 96c3-14 11-23 22-28m-16 6c7-11 18-16 31-15m-12 7c17-8 32-4 39 7m-19-16c13 0 22 8 25 17m3 1q6 8 5 17" fill="none" stroke="#92614c" strokeWidth="1.5" strokeLinecap="round" opacity=".67" />
          <path d="M301 113c-6-7-13-4-12 4 1 9 6 14 13 13m56-17c6-7 12-4 11 4-1 8-5 13-12 13" fill={`url(#${skinId})`} stroke="#935841" strokeWidth="1.5" />
          <path d="M293 117q5-4 7 8m65-7q-3-4-6 7" fill="none" stroke="#87503e" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M299 99c1-17 12-25 27-24 15 0 26 7 32 24l2 22c-1 13-7 26-17 34-6 5-14 8-21 5-13-5-23-18-25-35Z" fill={`url(#${skinId})`} />
          <path d="M301 120q0 25 20 38 13 7 24-5-11 4-20-1-16-8-20-28Z" fill="#a65d47" opacity=".42" />
          <path d="M308 125q7-5 14 0-6 5-14 0m33 0q7-5 14 0-5 5-14 0" fill="#e0a182" opacity=".48" />
          <path d="M306 104q7-4 16-1m15 0q8-4 16 0" fill="none" stroke="#5b382d" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M306 113q7-6 16 0-8 4-16 0m32 0q7-6 16-1-8 5-16 1" fill="#f0d6bc" />
          <circle cx="314.5" cy="112.6" r="2.55" fill="#462d27" />
          <circle cx="346.5" cy="112.1" r="2.55" fill="#462d27" />
          <path d="M306 113q7-6 16 0m16 0q7-6 16-1" fill="none" stroke="#58372d" strokeWidth="1.25" strokeLinecap="round" />
          <path d="M328 114q1 6-3 12 0 3 5 3m2-2q3 2 5-1" fill="none" stroke="#975642" strokeWidth="1.25" strokeLinecap="round" />
          <path d="m329 117 2 7" stroke="#dda380" strokeWidth="1.35" strokeLinecap="round" />
          <path className="cafe-scene__smile" d="M319 138q5 0 10-2l2 1q6 0 10-2-3 8-10 9-7 0-12-6" fill="#a25c4c" />
          <path className="cafe-scene__smile" d="M319 138q12 4 22-3" fill="none" stroke="#713e36" strokeWidth="1.25" strokeLinecap="round" />
          <path className="cafe-scene__mouth" d="M321 139q8-6 17-2-2 7-8 7-6 0-9-5" fill="#713e36" stroke="#a46050" strokeWidth="1.4" />
          <path className="cafe-scene__ready-smile" d="M318 137q12 3 24-2-4 10-12 10-8 0-12-8" fill="#713e36" stroke="#a46050" strokeWidth="1.3" />
          <path className="cafe-scene__ready-smile" d="M320 138q11 2 20-2l-2 3q-9 4-16 1Z" fill="#f7dfc7" />
          <path d="M326 149q5 1 9-1" stroke="#b16e56" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M295 128c-4 1-2 7 1 6 2 0 3-3 2-5m64-1c4 0 3 6 0 6-2 0-3-2-3-4" fill="none" stroke="#e9b96f" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M296 111c-5-12-4-28 5-36 9-11 24-13 35-9 12 4 21 10 28 7-2 10-9 15-17 14-15-2-22-10-33-2-7 5-13 11-18 26Z" fill="#412b25" />
          <path d="M297 96c6-14 17-24 28-24 14 0 17 9 28 9m-49 2q13-17 29-11m5-2q12 7 21 6" fill="none" stroke="#9c6950" strokeWidth="1.4" strokeLinecap="round" opacity=".61" />
        </g>

        <g className="cafe-scene__pose cafe-scene__wave">
          <path d="M273 223c-19 10-39 7-48-8-7-12-9-29-10-43l-3-10-5-9q-2-4 1-6 3-1 7 5l-2-12q0-4 3-4 3 0 4 5l3 9 1-13q0-4 3-4 3 0 3 5l1 13 3-9q1-4 4-3 2 1 1 6l-2 14 3-4q3-3 5-1 2 2-1 6l-7 10c0 16 7 34 16 35q8 2 15-3Z" fill={`url(#${skinId})`} stroke="#905c46" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M217 155q5-3 12 0m2 4q-7 1-8 8m-4 1q4 3 10 2" fill="none" stroke="#955440" strokeWidth="1.15" strokeLinecap="round" />
          <path d="M254 201q9-11 22-14l10 26q-13 11-26 10Z" fill={`url(#${shirtId})`} stroke="#986549" strokeWidth="1.7" strokeLinejoin="round" />
        </g>

        <g className="cafe-scene__pose cafe-scene__listen">
          <path d="M388 196q14-20 16-42l-4-11q-5-7-13-11-4-2-2-5 2-2 7 0l7 3-5-9q-3-5 0-7 3-1 6 4l7 9-2-10q-1-4 2-5 3 0 4 4l5 13 3-4q3-3 6-1 2 2-1 6l-5 11q6 39-18 71Z" fill={`url(#${skinId})`} stroke="#905c46" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M373 187q14 3 24 3l13 19q-12 10-24 13Z" fill={`url(#${shirtId})`} stroke="#986549" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M404 132q7 0 11 5m-13-1q5 3 6 8" fill="none" stroke="#955440" strokeWidth="1.15" strokeLinecap="round" />
        </g>

        <g className="cafe-scene__pose cafe-scene__prepare">
          <path d="M279 210q2 28 44 32l38 1q10-3 8-9-1-5-11-5l-29-2q-29-6-31-20" fill={`url(#${skinId})`} stroke="#905c46" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M270 199q10-8 18-8l12 19-22 11z" fill={`url(#${shirtId})`} stroke="#986549" strokeWidth="1.7" strokeLinejoin="round" />
          <g className="cafe-scene__mix">
            <path d="M386 212q-7 9-21 6l-12-4q-9-3-5-9 3-3 10-2l13 1 6-9" fill={`url(#${skinId})`} stroke="#905c46" strokeWidth="1.7" strokeLinecap="round" />
            <path d="m363 213-3 27" stroke="#794633" strokeWidth="3" strokeLinecap="round" />
          </g>
          <path d="m383 190 14 10-12 17-14-13z" fill={`url(#${shirtId})`} stroke="#986549" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M345 232h30l-4 24h-21z" fill="#f3dfb8" stroke="#8e674a" strokeWidth="2" />
          <path d="M375 235h5q7 0 4 6t-11 6" fill="none" stroke="#f3dfb8" strokeWidth="3" />
        </g>

        <g className="cafe-scene__pose cafe-scene__talk">
          <path d="M388 214q16 1 28-13l8-11q3-3 6-1 3 3-1 9l11-7q5-2 6 1 1 3-4 6l-9 6 12-4q4-1 5 2 0 3-4 5l-13 4q-12 21-36 24Z" fill={`url(#${skinId})`} stroke="#905c46" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M420 203q4-1 8 2m0 3-4 4" fill="none" stroke="#955440" strokeWidth="1.15" strokeLinecap="round" />
          <path d="M378 193q15 3 26 20l-12 24-19-18" fill={`url(#${shirtId})`} stroke="#986549" strokeWidth="1.7" strokeLinejoin="round" />
        </g>

        <g className="cafe-scene__pose cafe-scene__present">
          <path d="M276 211q8 14 27 13l22-6q9-2 11 3 2 7-9 10l-20 8q-26 8-43-11m128-18q-6 14-25 14l-17-5q-10-2-11 3-2 7 9 11l16 7q26 7 44-13" fill={`url(#${skinId})`} stroke="#905c46" strokeWidth="1.7" strokeLinecap="round" />
          <path d="m270 193 20 22-20 19-13-15m124-24-10 19 25 19 12-15" fill={`url(#${shirtId})`} stroke="#986549" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M313 224q-5 2-8 6m60-5q5 2 8 6" fill="none" stroke="#955440" strokeWidth="1.15" strokeLinecap="round" />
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
