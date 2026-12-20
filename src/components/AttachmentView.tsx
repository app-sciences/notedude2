"use client";

import React, { useEffect, useState } from "react";
import { AttachmentChip, type AttachmentRef } from "@notedude/ui";
import type { AttachmentStore } from "../lib/attachments";
import { viewableType } from "../lib/attachmentOpen";

/**
 * One attachment in the read view. A file is a chip; an image is drawn inline once its bytes
 * arrive, and shows as a chip until then (or if they never do — a deleted object must not
 * leave a hole in the note). Clicking either opens the file in a new tab.
 *
 * The image is drawn from a `blob:` URL made here and revoked when it leaves the screen, so no
 * shareable link to the file ever exists (#346).
 */
export function AttachmentView({
  attachment,
  store,
  onOpen,
}: {
  attachment: AttachmentRef;
  store: AttachmentStore | null;
  onOpen: (attachment: AttachmentRef) => void;
}) {
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    if (!attachment.image || !store) return;
    let cancelled = false;
    let url: string | null = null;
    store.blob(attachment.id).then(
      (blob) => {
        // A picture reference to something that is not a picture stays a chip.
        if (cancelled || !viewableType(blob.type)?.startsWith("image/")) return;
        url = URL.createObjectURL(blob);
        setImage({ id: attachment.id, url });
      },
      () => {},
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [attachment.id, attachment.image, store]);

  const open = () => onOpen(attachment);
  const src = attachment.image && image?.id === attachment.id ? image.url : null;

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={attachment.name}
        data-testid="attachment-image"
        onClick={(e) => { e.stopPropagation(); open(); }}
        style={{ display: "block", maxWidth: "100%", cursor: "pointer" }}
      />
    );
  }
  return <AttachmentChip name={attachment.name} onOpen={open} />;
}
