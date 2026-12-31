export type MemberRole = 'owner' | 'manager' | 'staff';

export interface Shop {
  id: string;
  name: string;
  shop_code: string;
  phone: string | null;
  email: string | null;
  address_line: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  gstin: string | null;
  low_stock_threshold: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  created_at: string;
  updated_at: string;
}

export interface Membership {
  id: string;
  shop_id: string;
  user_id: string;
  role: MemberRole;
  is_active: boolean;
  /** NULL when the membership is inactive (RLS hides the shop). */
  shop: Shop | null;
}

export interface EmployeeRow {
  id: string;
  user_id: string;
  role: MemberRole;
  is_active: boolean;
  created_at: string;
  deactivated_at: string | null;
  profile: Pick<Profile, 'full_name' | 'email' | 'phone'> | null;
}
