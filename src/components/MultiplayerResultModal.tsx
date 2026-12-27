import { Award, Coins, Crown, LogOut, ShoppingBag, Sparkles, Trophy, Users } from 'lucide-react';
import { getVehicleDef } from '../game/config';
import { MP_TEAM_COLORS, type MpMatchResult } from '../game/mpTypes';

interface MultiplayerResultModalProps {
  result: MpMatchResult;
  localPlayerId: string | null;
  onReturnToLobby: () => void;
  onOpenShop: () => void;
  onExitToTitle: () => void;
}

export function MultiplayerResultModal({
  result,
  localPlayerId,
  onReturnToLobby,
  onOpenShop,
  onExitToTitle,
}: MultiplayerResultModalProps) {
  const isTurf = result.mode === 'turf_war';
  const totalRewardCoins = result.baseCoins + result.bonusCoins;
  const totalRewardXp = result.baseXp + result.bonusXp;
  const meStanding = result.standings.find((s) => s.playerId === localPlayerId) ?? null;

  const heading = isTurf
    ? result.winnerTeam === 'tie'
      ? 'Turf War Tie!'
      : `${MP_TEAM_COLORS[result.winnerTeam ?? 'gold'].label} Team Wins!`
    : result.reason === 'goal_reached'
      ? 'Storm Rush Complete!'
      : 'Time Expired!';

  const subline = isTurf
    ? `Room ${result.roomCode} · Gold ${result.goldPct}% vs Blue ${result.bluePct}%`
    : result.reason === 'goal_reached'
      ? `Room ${result.roomCode} · ${result.clearedPct}% cleared · Bonus split ${result.playerCount} ways`
      : `Room ${result.roomCode} · Reached ${result.clearedPct}% cleared`;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0f1a26]/72 p-4">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#182636] text-[#f3f7fb] shadow-2xl">
        {/* Header */}
        <div
          className="border-b border-white/10 px-6 py-5 text-center"
          style={{
            background: isTurf
              ? result.winnerTeam === 'blue'
                ? 'linear-gradient(135deg, #0d2b45 0%, #182636 100%)'
                : 'linear-gradient(135deg, #3c2e10 0%, #182636 100%)'
              : result.reason === 'goal_reached'
                ? 'linear-gradient(135deg, #13362a 0%, #182636 100%)'
                : 'linear-gradient(135deg, #3a231c 0%, #182636 100%)',
          }}
        >
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10">
            {isTurf ? (
              <Trophy className="h-6 w-6 text-[#ffd166]" />
            ) : (
              <Users className="h-6 w-6 text-[#4fd1a5]" />
            )}
          </div>
          <h2 className="font-display text-3xl font-extrabold text-white">{heading}</h2>
          <p className="mt-1 text-xs font-semibold text-[#b8cde2]">{subline}</p>

          {isTurf && (
            <div className="mx-auto mt-3 max-w-xs space-y-1">
              <div className="flex justify-between text-[11px] font-extrabold tabular-nums">
                <span className="text-[#facc15]">Gold: {result.goldPct}%</span>
                <span className="text-[#38bdf8]">Blue: {result.bluePct}%</span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#0f1a26]">
                <div
                  className="h-full bg-[#facc15] transition-all"
                  style={{
                    width: `${
                      result.goldPct + result.bluePct > 0
                        ? (result.goldPct / (result.goldPct + result.bluePct)) * 100
                        : 50
                    }%`,
                  }}
                />
                <div
                  className="h-full bg-[#38bdf8] transition-all"
                  style={{
                    width: `${
                      result.goldPct + result.bluePct > 0
                        ? (result.bluePct / (result.goldPct + result.bluePct)) * 100
                        : 50
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Podium / Standings */}
        <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#9fb9d3]">
            {isTurf ? 'Final Podium · Snow Tiles Cleared' : 'Crew Breakdown'}
          </div>
          <div className="space-y-2">
            {result.standings.map((player, index) => {
              const rank = index + 1;
              const isSelf = player.playerId === localPlayerId;
              const teamMeta = MP_TEAM_COLORS[player.teamColor];
              const medalColor =
                rank === 1 ? 'text-[#ffd166]' : rank === 2 ? 'text-[#dbe4ee]' : 'text-[#e6a16c]';
              return (
                <div
                  key={player.playerId}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                    isSelf
                      ? 'border-[#ffd166]/70 bg-[#2b3f57]'
                      : 'border-white/10 bg-[#203247]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={`w-6 text-center text-sm font-extrabold tabular-nums ${medalColor}`}>
                      #{rank}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-extrabold text-white">
                          {player.nickname}
                          {isSelf ? ' (You)' : ''}
                        </span>
                        {player.isWinner && (
                          <Crown className="h-3.5 w-3.5 shrink-0 text-[#ffd166]" aria-label="Winner" />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[#9fb9d3]">
                        {isTurf && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase"
                            style={{
                              backgroundColor: teamMeta.softBg,
                              color: teamMeta.text,
                            }}
                          >
                            {teamMeta.label}
                          </span>
                        )}
                        <span className="truncate">{getVehicleDef(player.vehicle).name}</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-sm font-extrabold text-white">
                      {player.clearedCells.toLocaleString()} tiles
                    </div>
                    <div className="text-[11px] font-semibold text-[#a7c2dc]">
                      {player.score.toLocaleString()} pts
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Payout summary */}
          <div className="rounded-xl border border-white/10 bg-[#14202e] px-4 py-3">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="flex items-center gap-1.5 text-[#dbe8f5]">
                <Coins className="h-4 w-4 text-[#ffd166]" />
                {meStanding?.isWinner && isTurf
                  ? 'Winner Reward (Cash)'
                  : result.mode === 'coop' && result.reason === 'goal_reached'
                    ? 'Your Split Completion Bonus'
                    : 'Match Payout'}
              </span>
              <span className="text-sm font-extrabold text-[#ffd166] tabular-nums">
                +${totalRewardCoins.toLocaleString()}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs font-bold">
              <span className="flex items-center gap-1.5 text-[#a7c2dc]">
                <Sparkles className="h-3.5 w-3.5 text-[#4fd1a5]" />
                XP Earned
              </span>
              <span className="font-extrabold text-[#4fd1a5] tabular-nums">
                +{totalRewardXp.toLocaleString()} XP
              </span>
            </div>
            {result.bonusCoins > 0 && isTurf && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#ffe599]">
                <Award className="h-3.5 w-3.5 shrink-0" />
                <span>Includes +${result.bonusCoins} &amp; +{result.bonusXp} XP Winner Bonus!</span>
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 border-t border-white/10 px-6 py-4">
          <button
            type="button"
            onClick={onReturnToLobby}
            className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-[#f3b644] px-4 py-3 text-sm font-extrabold text-[#182636] hover:bg-[#ffca63]"
          >
            <Users className="h-4 w-4" />
            <span>Back to Lobby</span>
          </button>
          <button
            type="button"
            onClick={onOpenShop}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#c93a2b] px-3 py-2.5 text-xs font-extrabold text-white hover:bg-[#b53224]"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>Town Garage</span>
          </button>
          <button
            type="button"
            onClick={onExitToTitle}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 px-3 py-2.5 text-xs font-extrabold text-[#dbe8f5] hover:bg-white/18"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Solo Menu</span>
          </button>
        </div>
      </div>
    </div>
  );
}
