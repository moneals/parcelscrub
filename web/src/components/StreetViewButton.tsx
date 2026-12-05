import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular, GlobeLocationRegular } from '@fluentui/react-icons';
import type { BuildingResponse } from '@shared/types/api.js';

const useStyles = makeStyles({
  btn: { boxShadow: 'var(--ps-elev-1)' },
  surface: { maxWidth: 'min(960px, 96vw)', width: '960px' },
  frame: {
    width: '100%',
    aspectRatio: '16 / 10',
    border: 0,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground3,
    display: 'block',
  },
});

/**
 * Street View for the address point. With a Maps Embed key the panorama opens in a dialog (the iframe only loads
 * on click, so crawlers and casual visitors never hit Google); without one it opens Google Maps in a new tab.
 */
export function StreetViewButton({ streetView, address }: { streetView: NonNullable<BuildingResponse['streetView']>; address: string }) {
  const s = useStyles();
  const [open, setOpen] = useState(false);

  if (!streetView.embed) {
    return (
      <Button as="a" size="small" className={s.btn} icon={<GlobeLocationRegular />} href={streetView.url} target="_blank" rel="noopener noreferrer">
        Street view
      </Button>
    );
  }
  return (
    <Dialog open={open} onOpenChange={(_, d) => setOpen(d.open)}>
      <DialogTrigger disableButtonEnhancement>
        <Button size="small" className={s.btn} icon={<GlobeLocationRegular />}>
          Street view
        </Button>
      </DialogTrigger>
      <DialogSurface className={s.surface}>
        <DialogBody>
          <DialogTitle
            action={
              <DialogTrigger action="close">
                <Button appearance="subtle" aria-label="Close" icon={<DismissRegular />} />
              </DialogTrigger>
            }
          >
            Street view — {address}
          </DialogTitle>
          <DialogContent>
            {open && (
              <iframe
                className={s.frame}
                src={streetView.url}
                title={`Google Street View near ${address}`}
                loading="lazy"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            )}
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
