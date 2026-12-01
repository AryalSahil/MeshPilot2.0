import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type { ContactSubmission, PricingPlan } from '../shared/types.ts';

export const DEFAULT_PRICING_PLANS: PricingPlan[] = [
  {
    id: 'plan_free',
    name: 'Free',
    audience: 'For individual developers & testing',
    monthlyPriceInr: 0,
    annualPriceInr: 0,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'TLS Scan',
      'Ping',
    ],
    monthlyScanLimit: 50,
    monitoredWebsitesLimit: 2,
    scanHistoryDays: 7,
    reportAvailability: 'On-screen diagnostic views',
    supportLevel: 'Documentation & Community',
    highlighted: false,
    sortOrder: 1,
    active: true,
  },
  {
    id: 'plan_starter',
    name: 'Starter',
    audience: 'For solo website owners & makers',
    monthlyPriceInr: 299,
    annualPriceInr: 249,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 300,
    monitoredWebsitesLimit: 5,
    scanHistoryDays: 30,
    reportAvailability: 'History comparison & raw JSON',
    supportLevel: 'Email support (48h response)',
    highlighted: false,
    sortOrder: 2,
    active: true,
  },
  {
    id: 'plan_pro',
    name: 'Pro',
    audience: 'For IT professionals & growing teams',
    monthlyPriceInr: 699,
    annualPriceInr: 579,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'Open Port Scanner',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 1200,
    monitoredWebsitesLimit: 20,
    scanHistoryDays: 90,
    reportAvailability: 'Full history comparison & AI posture notes',
    supportLevel: 'Priority email support (24h)',
    highlighted: true,
    sortOrder: 3,
    active: true,
  },
  {
    id: 'plan_business',
    name: 'Business',
    audience: 'For high-uptime commercial operations',
    monthlyPriceInr: 1499,
    annualPriceInr: 1249,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'Open Port Scanner',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 4000,
    monitoredWebsitesLimit: 60,
    scanHistoryDays: 180,
    reportAvailability: 'Full audit trail & executive summaries',
    supportLevel: 'Priority engineering support',
    highlighted: false,
    sortOrder: 4,
    active: true,
  },
  {
    id: 'plan_agency',
    name: 'Agency',
    audience: 'For digital agencies & MSPs',
    monthlyPriceInr: 2999,
    annualPriceInr: 2499,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'Open Port Scanner',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 12000,
    monitoredWebsitesLimit: 200,
    scanHistoryDays: 365,
    reportAvailability: 'Multi-target audit archive & AI posture notes',
    supportLevel: 'Dedicated support channel',
    highlighted: false,
    sortOrder: 5,
    active: true,
  },
];

export async function fetchPricingPlans(): Promise<{ plans: PricingPlan[]; source: 'database' | 'default' }> {
  const path = 'pricingPlans';
  try {
    const q = query(collection(db, path), where('active', '==', true));
    const snap = await getDocs(q);
    if (snap.empty) {
      return { plans: DEFAULT_PRICING_PLANS, source: 'default' };
    }
    const plans = snap.docs
      .map((d) => d.data() as PricingPlan)
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
    return { plans, source: 'database' };
  } catch (error) {
    console.warn('Unable to load pricing plans from Firestore, using default catalog:', error);
    return { plans: DEFAULT_PRICING_PLANS, source: 'default' };
  }
}

export async function seedDefaultPricingPlansToFirestore(): Promise<void> {
  const path = 'pricingPlans';
  try {
    await Promise.all(
      DEFAULT_PRICING_PLANS.map((plan) =>
        setDoc(doc(db, path, plan.id), {
          ...plan,
          updatedAt: serverTimestamp(),
        })
      )
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePricingPlanToFirestore(plan: PricingPlan): Promise<void> {
  const path = `pricingPlans/${plan.id}`;
  try {
    await setDoc(doc(db, 'pricingPlans', plan.id), {
      ...plan,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function submitContactInquiry(input: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<string> {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  const id = `contact_${Date.now()}_${rand}`;
  const path = `contactSubmissions/${id}`;

  const payload = {
    id,
    name: input.name.trim().slice(0, 120),
    email: input.email.trim().slice(0, 320),
    subject: input.subject.trim().slice(0, 200),
    message: input.message.trim().slice(0, 4000),
    status: 'new' as const,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'contactSubmissions', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchContactSubmissionsForAdmin(): Promise<ContactSubmission[]> {
  const path = 'contactSubmissions';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs.map((d) => d.data() as ContactSubmission);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
