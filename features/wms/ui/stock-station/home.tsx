import { SiteAction, SiteFrame, SiteHeading, StationPlace, WhereLine, navigate, useBoundStation, useWhere } from '@makan/command-center/kit/stock-station';
import { href } from '@makan/contracts/client';
import { routes } from '../../domain/values.ts';
import { s } from './strings.ts';

/** The stock phone's home: where it records, where the phone is, and the four things it records. */
export default function StockStationHome() {
  const station = useBoundStation();
  const { now } = useWhere();
  const go = (path: string) => () => {
    navigate(path);
  };
  return (
    <SiteFrame title={s.home.title}>
      <SiteHeading level="page" title={s.home.title} lead={s.home.lead} />
      <StationPlace station={station} />
      <WhereLine where={now} />
      <SiteAction action={{ label: s.home.supplierDelivery, onClick: go(href(routes.stockStationSupplierDelivery, {})) }} />
      <SiteAction action={{ label: s.home.sendTransfer, onClick: go(href(routes.stockStationSendTransfer, {})) }} tone="light" />
      <SiteAction action={{ label: s.home.receiveTransfer, onClick: go(href(routes.stockStationReceiveTransfer, {})) }} tone="light" />
      <SiteAction action={{ label: s.home.waste, onClick: go(href(routes.stockStationWaste, {})) }} tone="light" />
    </SiteFrame>
  );
}
