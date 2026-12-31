import type { ReactNode } from "react";
import QrCode from "@/components/QrCode";
import type { SetupPhones } from "@/lib/useSetupPhones";

// One spot's own code: scanning it also tells the board where that person
// is sitting. Fills its card, beside or above `children`.
export default function SeatQr({
  phones,
  seatIndex,
  children,
}: {
  phones: SetupPhones;
  seatIndex: number;
  children: ReactNode;
}) {
  const box = "w-[min(100cqw,48cqh,16rem)] shrink-0 rounded-xl wide:w-[min(100cqh,48cqw,16rem)]";
  return (
    <div className="min-h-0 flex-1 [container-type:size]">
      <div className="flex h-full w-full flex-col items-center gap-2 wide:flex-row wide:gap-3">
        {phones.room ? (
          <QrCode value={`${window.location.origin}/join/${phones.room.id}?s=${seatIndex}`} className={box} />
        ) : (
          <div
            className={`${box} flex aspect-square flex-col items-center justify-center gap-2 bg-neutral-800/60 p-2 text-center text-xs text-neutral-400`}
          >
            {phones.error ? (
              <>
                Couldn&apos;t load the code
                <button
                  onClick={phones.prepareRoom}
                  className="rounded-full bg-neutral-700 px-4 py-2 font-semibold text-emerald-400 active:scale-95"
                >
                  Try again
                </button>
              </>
            ) : (
              "Loading code…"
            )}
          </div>
        )}
        <div className="flex min-h-0 w-full flex-1 flex-col justify-center gap-1.5 wide:h-full">{children}</div>
      </div>
    </div>
  );
}
