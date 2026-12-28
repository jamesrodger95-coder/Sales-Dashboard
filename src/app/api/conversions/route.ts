export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { fetchCalendarEvents, isSalesCall, extractLeadName, getExternalAttendeeEmail, extractPhone, extractCountry, detectBookingPlatform } from '@/lib/google-calendar';
import { buildEmailMaps, fetchAllJamesDeals, fetchAllJamesLeads, isZohoConfigured } from '@/lib/zoho-client';
import { bookingSummary, type BookingStatus as Status } from '@/lib/data-engine';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const now = new Date();
    const year = parseInt(searchParams.get('year') || String(now.getFullYear()));
    const month = parseInt(searchParams.get('month') || String(now.getMonth()));
    const mStart = new Date(year, month, 1);
    const mEnd = new Date(year, month + 1, 1);
    const monthLabel = mStart.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

    // STEP 1: Calendar bookings for the selected month only
    const events = await fetchCalendarEvents(mStart.toISOString(), mEnd.toISOString());
    const calls = events.filter(e => isSalesCall(e) && new Date(e.start) >= mStart);

    if (!isZohoConfigured()) {
      return NextResponse.json({ zohoConnected: false, month: monthLabel, totalCalls: calls.length, records: calls.map(e => ({
        name: extractLeadName(e), email: getExternalAttendeeEmail(e), phone: extractPhone(e),
        date: e.start, country: extractCountry(e), status: 'pending' as Status, stage: null, value: null, dealName: null,
        platform: detectBookingPlatform(e), leadSource: null,
      })) });
    }

    const [leads, deals] = await Promise.all([fetchAllJamesLeads(), fetchAllJamesDeals()]);
    const { records, showedUp, convRate } = bookingSummary(calls, buildEmailMaps(leads, deals), now);
    const c: Record<Status, number> = { ordered: 0, demo_done: 0, no_show: 0, gone_cold: 0, in_pipeline: 0, direct_booking: 0, pending: 0 };
    records.forEach(r => { c[r.status]++; });

    // STEP 3: Derived metrics
    const totalCalls = calls.length;
    const showRate = totalCalls > 0 ? Math.round((showedUp / totalCalls) * 100) : 0;
    const noShowRate = totalCalls > 0 ? Math.round((c.no_show / totalCalls) * 100) : 0;

    // STEP 4: Sanity check
    const sum = Object.values(c).reduce((a, b) => a + b, 0);

    // Country breakdown
    const byCountry: Record<string, { calls: number; ordered: number }> = {};
    records.forEach(r => {
      const co = r.country || 'Unknown';
      if (!byCountry[co]) byCountry[co] = { calls: 0, ordered: 0 };
      byCountry[co].calls++;
      if (r.status === 'ordered') byCountry[co].ordered++;
    });

    return NextResponse.json({
      zohoConnected: true,
      month: monthLabel, year, monthIndex: month,
      totalCalls,
      ...c,
      showedUp,
      convRate,
      convRateDetail: `${c.ordered} ordered from ${showedUp} demos`,
      showRate,
      noShowRate,
      records,
      byCountry,
      sanity: { total: totalCalls, sum, ok: sum === totalCalls },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed';
    console.error('[Conversions]', error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
