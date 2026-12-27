import { ShoppingBag, Users, Volume2, VolumeX, WifiOff } from 'lucide-react';

interface TitleOverlayProps {
  bestDay: number;
  bestScore: number;
  currentDay: number;
  muted: boolean;
  isOnline: boolean;
  onStart: () => void;
  onOpenGarage: () => void;
  onOpenMultiplayer: () => void;
  onToggleMute: () => void;
}

export function TitleOverlay({
  bestDay,
  bestScore,
  currentDay,
  muted,
  isOnline,
  onStart,
  onOpenGarage,
  onOpenMultiplayer,
  onToggleMute,
}: TitleOverlayProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-6 sm:p-10">
      {/* Subtle top-right sound toggle only */}
      <div className="flex items-start justify-end gap-2">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[#233245]/15 bg-[#f7fafd]/92 text-[#1d2c3f] shadow-md transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c93a2b]"
        >
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      </div>

      {/* Title lockup anchored cleanly in calm lower-left space so central 3D village shines */}
      <div className="flex flex-col items-start gap-4 max-w-2xl">
        {/* Bespoke inline SVG title lockup */}
        <svg
          viewBox="0 0 460 120"
          className="w-[310px] sm:w-[410px] h-auto drop-shadow-[0_4px_12px_rgba(24,38,56,0.22)]"
          role="img"
          aria-label="Flurry Ridge"
        >
          {/* Stylized alpine peak & sun crest */}
          <g transform="translate(8, 12)">
            <circle cx="38" cy="24" r="14" fill="#f3b644" />
            <path d="M2 74 L30 22 L54 58 L66 40 L90 74 Z" fill="#1d2f44" />
            <path d="M30 22 L42 40 L33 38 L26 44 L19 39 Z" fill="#f8fbff" />
            <path d="M66 40 L74 52 L67 51 L61 55 L58 50 Z" fill="#f8fbff" />
            <path d="M6 74 Q46 66 86 74 L86 80 L6 80 Z" fill="#c93a2b" />
          </g>
          <text
            x="110"
            y="66"
            fill="#19283b"
            fontFamily="Fraunces, Georgia, serif"
            fontWeight="800"
            fontSize="58"
            letterSpacing="-1.5"
          >
            Flurry
          </text>
          <text
            x="112"
            y="108"
            fill="#c93a2b"
            fontFamily="Fraunces, Georgia, serif"
            fontWeight="800"
            fontSize="44"
            letterSpacing="-1"
          >
            Ridge
          </text>
        </svg>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onStart}
            className="pointer-events-auto rounded-xl bg-[#c93a2b] px-7 py-3.5 text-base font-bold text-[#fffaf5] shadow-[0_8px_20px_rgba(201,58,43,0.35)] transition-transform duration-150 hover:scale-[1.03] hover:bg-[#b83224] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#19283b] whitespace-nowrap"
          >
            {currentDay > 1 ? `Solo Career · Day ${currentDay}` : 'Solo Career'}
          </button>

          <button
            type="button"
            onClick={onOpenGarage}
            className="pointer-events-auto flex items-center gap-2 rounded-xl border border-[#19283b]/20 bg-[#f7fafd]/95 px-5 py-3.5 text-base font-bold text-[#19283b] shadow-md transition-transform duration-150 hover:scale-[1.02] hover:bg-white active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c93a2b] whitespace-nowrap"
          >
            <ShoppingBag className="h-4 w-4 text-[#c93a2b]" />
            <span>Garage</span>
          </button>

          <div
            className="pointer-events-auto group relative"
            title={isOnline ? 'Host or join a room-code match' : 'Requires Internet'}
          >
            <button
              type="button"
              disabled={!isOnline}
              aria-disabled={!isOnline}
              onClick={onOpenMultiplayer}
              className={`flex items-center gap-2 rounded-xl border px-5 py-3.5 text-base font-bold shadow-md transition-transform duration-150 whitespace-nowrap ${
                isOnline
                  ? 'border-[#19283b]/20 bg-[#182636]/92 text-[#ffd166] hover:scale-[1.02] hover:bg-[#24384f] active:scale-[0.98]'
                  : 'cursor-not-allowed border-[#19283b]/15 bg-[#2a394a]/78 text-[#9db0c4]'
              }`}
            >
              {isOnline ? <Users className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
              <span>Multiplayer</span>
            </button>
            {!isOnline && (
              <span
                role="tooltip"
                className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 rounded-lg bg-[#182636] px-2.5 py-1 text-[11px] font-bold text-[#ffe599] shadow-lg opacity-0 transition-opacity group-hover:opacity-100 whitespace-nowrap"
              >
                Requires Internet
              </span>
            )}
          </div>

          {(bestScore > 0 || bestDay > 1) && (
            <div className="rounded-xl border border-[#19283b]/15 bg-[#f7fafd]/90 px-4 py-3 text-sm font-semibold text-[#233245] shadow-sm tabular-nums whitespace-nowrap">
              Best Day {bestDay} · {bestScore.toLocaleString()} pts
            </div>
          )}
        </div>

        <p className="rounded-lg bg-[#19283b]/78 px-3.5 py-2 text-xs font-semibold tracking-wide text-[#eef4fb] whitespace-nowrap">
          {isOnline
            ? 'WASD / Arrows Drive · Space Drift & Boost · E Garage · Esc Pause'
            : 'Offline Mode — Solo Career & Garage saved locally · Multiplayer requires internet'}
        </p>
      </div>
    </div>
  );
}
