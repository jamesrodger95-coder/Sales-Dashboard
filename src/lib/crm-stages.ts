export const LEAD_PRE_PURCHASE = ['Warm Lead', 'High NPS Lead', 'First Contact Made', 'Virtual Demo Booked'];
export const LEAD_DEMO_DONE = ['Virtual Demo Completed', 'Demo Completed'];
export const LEAD_PURCHASED = ['Purchased'];
export const LEAD_NO_SHOW = ['No Show'];
export const LEAD_GONE_COLD = ['No Contact From Customer', 'No Contact', 'No Contact -'];
export const LEAD_LOST = ['Customer Said No', 'Not a Lead', 'Dead Lead', 'Lost Lead'];

// Deal stages
export const DEAL_AWAITING = ['Awaiting Measurements', 'Pending Payment Authorisation'];
export const DEAL_IN_PROGRESS = ['Measurement Issues', 'Measurements Final Checks', 'Awaiting Prescription', 'Prescription Processing Required', 'Prescription Ordered', 'UB Order Placed', 'In Manufacturing', 'Order Assembled'];
export const DEAL_READY = ['Address Confirmed', 'Order Ready to Send'];
export const DEAL_SHIPPED = ['Order Dispatched to Customer', 'Not Dispatched By Post', 'Order Dispatched to Australia', 'UB Shipped'];
export const DEAL_POST_DELIVERY = ['Order Arrived', 'Pending Fit Call', 'Fit not confirmed - customer trialling', 'Loupes Fit', 'Customer Happy', 'No Response from Customer', 'First Repair Raised', 'Second Repair Raised'];
export const DEAL_PROBLEM = ['Customers Not Ordered', 'Order Refunded', 'LATE', 'Unsold Returned'];

export const ACTIVE_ORDER_STAGES = [...DEAL_AWAITING, ...DEAL_IN_PROGRESS, ...DEAL_READY];
export const ACTIVE_LEAD_STAGES = ['Registered', 'First Contact Made', 'Warm Lead', 'High NPS Lead', 'Booked In', 'Virtual Demo Booked', 'Virtual Demo Completed'];

export function pipelineLeadStage(status: string | null, modified: string, now: number) {
  const age = now - Date.parse(modified);
  const demo = !!status && LEAD_DEMO_DONE.includes(status);
  if (!(age <= (demo ? 60 : 30) * 86400000)) return null;
  if (demo) return 'Virtual Demo Completed';
  if (!status || ['-None-', 'Registered', 'Not Contacted'].includes(status)) return 'Registered';
  if (LEAD_GONE_COLD.includes(status)) return 'No Contact';
  if (status === 'No Show' || ACTIVE_LEAD_STAGES.includes(status)) return status;
  return null;
}
