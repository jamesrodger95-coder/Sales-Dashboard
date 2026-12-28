export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import {
  fetchAllJamesLeads, fetchAllJamesDeals, isZohoConfigured, isOrder,
  getDealValue, getLeadPhone, buildEmailMaps,
  isInMonth,
  DEAL_SHIPPED, DEAL_POST_DELIVERY, LEAD_GONE_COLD,
} from '@/lib/zoho-client';
import { fetchCalendarEvents, isSalesCall } from '@/lib/google-calendar';
import { bookingSummary } from '@/lib/data-engine';

function daysSince(dateStr: string): number {
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}

function monthRange(year: number, month: number): { start: Date; end: Date } {
  return {
    start: new Date(year, month, 1),
    end: new Date(year, month + 1, 1),
  };
}

export async function GET(request: NextRequest) {
  if (!isZohoConfigured()) {
    return NextResponse.json({ configured: false });
  }

  try {
    const { searchParams } = new URL(request.url);
    const now = new Date();
    const year = parseInt(searchParams.get('year') || String(now.getFullYear()));
    const month = parseInt(searchParams.get('month') || String(now.getMonth())); // 0-indexed
    const { start: mStart, end: mEnd } = monthRange(year, month);
    const monthLabel = mStart.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

    console.log(`[Reports] Generating for ${monthLabel}`);

    // Fetch all data (cached)
    const [leads, deals] = await Promise.all([fetchAllJamesLeads(), fetchAllJamesDeals()]);

    // Use the same calendar cohorts for the selected month and the trend lines.
    const trendStart = new Date(year, month - 5, 1);
    const calEvents = await fetchCalendarEvents(trendStart.toISOString(), mEnd.toISOString());
    const allCalls = calEvents.filter(isSalesCall);
    const maps = buildEmailMaps(leads, deals);
    const monthly = (y: number, m: number) => bookingSummary(allCalls.filter(e => isInMonth(e.start, y, m)), maps, now);
    const completed = monthly(year, month);
    const salesCalls = completed.records;

    // Helper: leads currently at a status (regardless of when)
    const leadsCurrentlyAt = (statuses: string[]) =>
      leads.filter(l => l.Status && statuses.includes(l.Status));

    // Helper: deals entering a stage this month
    const dealsInStageThisMonth = (stages: string[]) =>
      deals.filter(d => stages.includes(d.Stage) && isInMonth(d.Modified_Time, year, month));

    // Helper: deals currently at stages
    const dealsCurrentlyAt = (stages: string[]) =>
      deals.filter(d => stages.includes(d.Stage));

    // === REPORT 1: New E-Com Leads (created this month — ALL leads created in window) ===
    // Rule: count by Created_Time only. Current Status is irrelevant — a lead that came in
    // in May and progressed to FCM still "arrived in May".
    const newLeadsThisMonth = leads.filter(l => isInMonth(l.Created_Time, year, month));
    // Subset still waiting for first contact (over 24h)
    const staleSubset = newLeadsThisMonth.filter(l =>
      (!l.Status || l.Status === 'Registered' || l.Status === '-None-' || l.Status === 'Not Contacted')
      && daysSince(l.Created_Time) > 1
    );

    // Breakdown by current status — answers "where did these {count} new leads end up?"
    const byStatus: Record<string, number> = {};
    newLeadsThisMonth.forEach(l => {
      const s = l.Status && l.Status !== '-None-' ? l.Status : 'Registered';
      byStatus[s] = (byStatus[s] || 0) + 1;
    });

    const report1 = {
      title: 'New Leads',
      type: 'monthly' as const,
      count: newLeadsThisMonth.length,
      staleCount: staleSubset.length,
      byStatus,
      data: newLeadsThisMonth
        .slice()
        .sort((a, b) => (b.Created_Time || '').localeCompare(a.Created_Time || ''))
        .map(l => ({
          name: l.Full_Name, email: l.Email, phone: getLeadPhone(l),
          country: l.Country, created: l.Created_Time, daysSince: daysSince(l.Created_Time),
          status: l.Status && l.Status !== '-None-' ? l.Status : 'Registered',
          stale: daysSince(l.Created_Time) > 1 && (!l.Status || l.Status === 'Registered' || l.Status === '-None-' || l.Status === 'Not Contacted'),
        })),
    };

    // Count each booking once, even if the customer's current CRM status has changed.
    const crmData = salesCalls.filter(r => r.matched).map(r => ({ ...r, source: 'CRM' }));
    const directData = salesCalls.filter(r => !r.matched).map(r => ({ ...r, source: 'Direct' }));
    const report2 = {
      title: 'Demos Booked',
      type: 'monthly' as const,
      crmCount: crmData.length,
      directCount: directData.length,
      totalCount: salesCalls.length,
      calendarTotal: salesCalls.length,
      crmData, directData,
    };

    // === REPORT 3: No Contact Leads ===
    const allNoContact = leadsCurrentlyAt(LEAD_GONE_COLD);
    const noContactThisMonth = allNoContact.filter(l => isInMonth(l.Modified_Time, year, month));

    const report3 = {
      title: 'No Contact Leads',
      type: 'monthly' as const,
      thisMonthCount: noContactThisMonth.length,
      totalCurrentCount: allNoContact.length,
      data: noContactThisMonth.map(l => ({
        name: l.Full_Name, email: l.Email, phone: getLeadPhone(l),
        country: l.Country, created: l.Created_Time, wentCold: l.Modified_Time,
        daysSinceActivity: daysSince(l.Modified_Time),
        recentlyCold: daysSince(l.Modified_Time) <= 7,
      })),
    };

    // === REPORT 4: Demos Completed ===
    const allVDC = leadsCurrentlyAt(['Virtual Demo Completed', 'Demo Completed']); // legacy snapshot for reference

    console.log(`[Reports] ${monthLabel} demos completed = ${completed.showedUp}`, completed.debug);

    const report4 = {
      title: 'Demos Completed',
      type: 'monthly' as const,
      thisMonthCount: completed.showedUp,
      totalPending: allVDC.length,
      debug: completed.debug,
      data: completed.items.map(it => {
        const days = Math.floor((Date.now() - new Date(it.date).getTime()) / 86400000);
        return {
          name: it.name, email: it.email, phone: it.phone,
          country: it.country, demoDate: it.date, daysSinceDemo: days,
          hasOrder: it.hasOrder,
          orderStage: it.status,
          orderValue: it.value,
          source: it.source,
          urgency: it.hasOrder ? 'ordered' : days > 14 ? 'at_risk' : days > 7 ? 'follow_up' : 'ok',
        };
      }),
    };

    const demoToOrderRate = completed.convRate;
    const report5 = {
      title: 'No Shows',
      type: 'monthly' as const,
      thisMonthCount: completed.noShowItems.length,
      totalCount: leadsCurrentlyAt(['No Show']).length,
      noShowRate: salesCalls.length ? Math.round(100 * completed.noShowItems.length / salesCalls.length) : 0,
      data: completed.noShowItems.map(r => ({
        ...r, noShowDate: r.date, daysSince: daysSince(r.date),
      })),
    };

    // === REPORT 6: Awaiting Measurements ===
    const awaitingMeasurements = dealsCurrentlyAt(['Awaiting Measurements']);
    const report6 = {
      title: 'Awaiting Measurements',
      type: 'snapshot' as const,
      currentCount: awaitingMeasurements.length,
      enteredThisMonth: dealsInStageThisMonth(['Awaiting Measurements']).length,
      data: awaitingMeasurements.map(d => {
        const days = daysSince(d.Modified_Time);
        return {
          name: d.Deal_Name, email: d.Email, phone: d.Phone,
          country: d.Country, orderDate: d.Created_Time, daysWaiting: days,
          amount: getDealValue(d),
          urgency: days > 10 ? 'red' : days > 7 ? 'amber' : 'green',
        };
      }),
    };

    // === REPORT 7: Measurement Final Checks ===
    const finalChecks = dealsCurrentlyAt(['Measurements Final Checks']);
    const report7 = {
      title: 'Final Checks',
      type: 'snapshot' as const,
      currentCount: finalChecks.length,
      data: finalChecks.map(d => {
        const days = daysSince(d.Modified_Time);
        return {
          name: d.Deal_Name, email: d.Email, orderDate: d.Created_Time,
          daysInCheck: days, amount: getDealValue(d),
          urgency: days > 5 ? 'red' : days > 3 ? 'amber' : 'green',
        };
      }),
    };

    // === REPORT 8: Orders In Process ===
    const inManufacturing = dealsCurrentlyAt(['In Manufacturing']);
    const assembled = dealsCurrentlyAt(['Order Assembled']);
    const readyToSend = dealsCurrentlyAt(['Order Ready to Send']);
    const addressConfirmed = dealsCurrentlyAt(['Address Confirmed']);
    const measurementIssues = dealsCurrentlyAt(['Measurement Issues']);

    const allInProcess = [...inManufacturing, ...assembled, ...readyToSend, ...addressConfirmed, ...measurementIssues];
    const report8 = {
      title: 'Orders In Process',
      type: 'snapshot' as const,
      totalCount: allInProcess.length,
      breakdown: {
        manufacturing: inManufacturing.length,
        assembled: assembled.length,
        readyToSend: readyToSend.length,
        addressConfirmed: addressConfirmed.length,
        measurementIssues: measurementIssues.length,
      },
      data: allInProcess.map(d => {
        const days = daysSince(d.Modified_Time);
        return {
          name: d.Deal_Name, country: d.Country, orderDate: d.Created_Time,
          stage: d.Stage, daysInStage: days, amount: getDealValue(d),
          delayed: d.Stage === 'In Manufacturing' && days > 105,
        };
      }),
    };

    // === REPORT 9: Orders Dispatched ===
    const dispatchedThisMonth = dealsInStageThisMonth([...DEAL_SHIPPED, ...DEAL_POST_DELIVERY]);
    const arrivedThisMonth = dealsInStageThisMonth(['Order Arrived']);
    const dispatchedValue = dispatchedThisMonth.reduce((s, d) => s + getDealValue(d), 0);

    const report9 = {
      title: 'Dispatch & Delivery Updates',
      type: 'monthly' as const,
      dispatchedCount: dispatchedThisMonth.length,
      arrivedCount: arrivedThisMonth.length,
      revenueDispatched: Math.round(dispatchedValue),
      data: dispatchedThisMonth.map(d => ({
        name: d.Deal_Name, country: d.Country, stage: d.Stage,
        date: d.Modified_Time, amount: getDealValue(d),
      })),
    };

    // === 6-month trends ===
    const trends: Record<string, number[]> = {
      newLeads: [], demosBooked: [], noContact: [], demosCompleted: [],
      noShows: [], ordersCreated: [], dispatched: [],
    };
    for (let i = 5; i >= 0; i--) {
      const tYear = i === 0 ? year : new Date(year, month - i).getFullYear();
      const tMonth = i === 0 ? month : new Date(year, month - i).getMonth();
      trends.newLeads.push(leads.filter(l => isInMonth(l.Created_Time, tYear, tMonth)).length);
      const cohort = i === 0 ? completed : monthly(tYear, tMonth);
      trends.demosBooked.push(cohort.records.length);
      trends.noContact.push(allNoContact.filter(l => isInMonth(l.Modified_Time, tYear, tMonth)).length);
      trends.demosCompleted.push(cohort.showedUp);
      trends.noShows.push(cohort.noShowItems.length);
      trends.ordersCreated.push(deals.filter(d => isOrder(d) && isInMonth(d.Created_Time, tYear, tMonth)).length);
      trends.dispatched.push(deals.filter(d => [...DEAL_SHIPPED, ...DEAL_POST_DELIVERY].includes(d.Stage) && isInMonth(d.Modified_Time, tYear, tMonth)).length);
    }

    // Month labels for trends
    const trendLabels: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(year, month - i, 1);
      trendLabels.push(d.toLocaleDateString('en-GB', { month: 'short' }));
    }

    return NextResponse.json({
      configured: true,
      month: monthLabel,
      year, monthIndex: month,
      reports: { report1, report2, report3, report4, report5, report6, report7, report8, report9 },
      demoToOrderRate,
      trends,
      trendLabels,
      totalLeads: leads.length,
      totalDeals: deals.length,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Reports failed';
    console.error('[Reports]', error);
    return NextResponse.json({ configured: true, error: msg }, { status: 500 });
  }
}
