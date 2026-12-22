import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Trans } from "@lingui/react/macro";
import type { SkinBasedOnRef } from "../../lib/skins";
import { Avatar } from "../ui/Avatar";
import { UsernameText } from "../ui/UsernameText";
import { SkinPreviewImage } from "./SkinCard";

// The skin this one was made from, as its own row under the preview: what it
// looks like, its name and who uploaded it. The whole row opens its page.
export function SkinBasedOn({ skin }: { skin: SkinBasedOnRef }) {
  return (
    <Link
      to="/skins/$id"
      params={{ id: skin.slug ?? skin.id }}
      className="mt-4 flex items-stretch overflow-hidden rounded-xl bg-osu-b4 transition hover:brightness-110"
    >
      {skin.previewUrl && (
        <span className="relative w-[116px] shrink-0 sm:w-[150px]">
          <SkinPreviewImage src={skin.previewUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        </span>
      )}
      <span className="flex min-h-[84px] min-w-0 flex-1 flex-col justify-center gap-1 px-4 py-2.5">
        <span className="text-[12px] text-osu-f1"><Trans>Based on</Trans></span>
        <span className="line-clamp-2 text-[15px] font-bold leading-tight text-white [overflow-wrap:anywhere]">{skin.name}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-osu-f1">
          <span className="shrink-0"><Trans>uploaded by</Trans></span>
          <Avatar userId={skin.ownerUserId} size={16} shape="circle" />
          <span className="min-w-0 truncate font-semibold text-osu-l2">
            <UsernameText username={skin.ownerUsername} userId={skin.ownerUserId} />
          </span>
        </span>
      </span>
      <ChevronRight className="mr-4 h-4 w-4 shrink-0 self-center text-osu-f1" aria-hidden="true" />
    </Link>
  );
}
