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
import {
  DEFAULT_PRICING_PLANS,
  resolvePlanDefaults,
} from '../shared/subscriptionPlans.ts';
import type { ContactSubmission, PricingPlan } from '../shared/types.ts';

export { DEFAULT_PRICING_PLANS };

export async function fetchPricingPlans(): Promise<{ plans: PricingPlan[]; source: 'database' | 'default' }> {
  const path = 'pricingPlans';
  try {
    const q = query(collection(db, path), where('active', '==', true));
    const snap = await getDocs(q);
    if (snap.empty) {
      return { plans: DEFAULT_PRICING_PLANS, source: 'default' };
    }
    const plans = snap.docs
      .map((d) => resolvePlanDefaults(d.data() as PricingPlan))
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
