import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { usePopover } from "../components/usePopover";
import { EMOJI, emojiPicture } from "./emoji";

/** the button beside the field and its box of pictures; it stays open for several pictures and goes when typing begins */
export function EmojiPicker({ disabled, onPick }: { disabled: boolean; onPick: (code: string) => void }) {
  const { t } = useTranslation();
  const { open, setOpen, toggle, root } = usePopover();
  // typing goes on in the field: the box has done its work
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener("input", close);
    return () => document.removeEventListener("input", close);
  }, [open, setOpen]);
  return (
    <div className="chat-emoji" ref={root}>
      <button type="button" className="chat-emoji-button" aria-haspopup="true" aria-expanded={open} aria-label={t("chat.emoji")} title={t("chat.emoji")} disabled={disabled} onClick={toggle} data-testid="chat-emoji"><img src={emojiPicture("smile")} alt="" width={30} height={30} /></button>
      {open && !disabled && (
        <div className="chat-emoji-box" role="group" aria-label={t("chat.emoji")}>
          {Object.keys(EMOJI).map((code) => <button key={code} type="button" onClick={() => onPick(code)} aria-label={code} title={`:${code}:`}><img src={emojiPicture(code)} alt="" width={34} height={34} /></button>)}
        </div>
      )}
    </div>
  );
}
