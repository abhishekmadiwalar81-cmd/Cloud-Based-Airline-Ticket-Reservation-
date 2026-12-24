import type { SeatMapConfig } from '../db/schema.ts';

export interface GeneratedSeatSpec {
  seatNumber: string;
  rowNum: number;
  colLetter: string;
  cabin: 'business' | 'economy';
  seatType: 'standard' | 'window' | 'aisle' | 'middle' | 'extra_legroom' | 'exit_row';
  priceCents: number;
  status: 'available' | 'occupied' | 'restricted';
  restrictedReason: string | null;
}

export function buildSeatSpecs(
  businessRows: number,
  economyRows: number,
  config: SeatMapConfig,
  preOccupied: Set<string> = new Set(),
): GeneratedSeatSpec[] {
  const specs: GeneratedSeatSpec[] = [];
  const exitSet = new Set(config.exitRows);
  const extraSet = new Set(config.extraLegroomRows);
  const restrictedSet = new Set(config.restrictedSeats);

  // Business cabin rows 1..businessRows
  for (let r = 1; r <= businessRows; r++) {
    for (const col of config.businessCols) {
      const seatNumber = `${r}${col}`;
      const isRestricted = restrictedSet.has(seatNumber);
      const isOccupied = !isRestricted && preOccupied.has(seatNumber);
      specs.push({
        seatNumber,
        rowNum: r,
        colLetter: col,
        cabin: 'business',
        seatType:
          col === config.businessCols[0] || col === config.businessCols[config.businessCols.length - 1]
            ? 'window'
            : 'aisle',
        priceCents: config.businessSeatPriceCents,
        status: isRestricted ? 'restricted' : isOccupied ? 'occupied' : 'available',
        restrictedReason: isRestricted ? 'Crew rest / bulkhead reserved' : null,
      });
    }
  }

  // Economy cabin rows (businessRows + 1)..(businessRows + economyRows)
  const startRow = businessRows + 1;
  const endRow = businessRows + economyRows;
  const econCount = config.economyCols.length;
  for (let r = startRow; r <= endRow; r++) {
    const isExit = exitSet.has(r);
    const isExtra = extraSet.has(r);
    for (let idx = 0; idx < econCount; idx++) {
      const col = config.economyCols[idx]!;
      const seatNumber = `${r}${col}`;
      const isRestricted = restrictedSet.has(seatNumber);
      const isOccupied = !isRestricted && preOccupied.has(seatNumber);

      let seatType: GeneratedSeatSpec['seatType'] = 'standard';
      let priceCents = 0;

      if (isExit) {
        seatType = 'exit_row';
        priceCents = config.extraLegroomPriceCents + 1000;
      } else if (isExtra) {
        seatType = 'extra_legroom';
        priceCents = config.extraLegroomPriceCents;
      } else if (idx === 0 || idx === econCount - 1) {
        seatType = 'window';
        priceCents = config.windowAislePriceCents;
      } else if (idx === 2 || idx === 3) {
        seatType = 'aisle';
        priceCents = config.windowAislePriceCents;
      } else {
        seatType = 'middle';
        priceCents = 0;
      }

      specs.push({
        seatNumber,
        rowNum: r,
        colLetter: col,
        cabin: 'economy',
        seatType,
        priceCents,
        status: isRestricted ? 'restricted' : isOccupied ? 'occupied' : 'available',
        restrictedReason: isRestricted
          ? 'Emergency equipment / crew blocked'
          : isExit
            ? null
            : null,
      });
    }
  }

  return specs;
}
