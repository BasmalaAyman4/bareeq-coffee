export type OrganizationSettings = {
  organization_id: string;
  display_name: string;
  currency: string;
  timezone: string;
  language: 'ar' | 'en';
  public_site_url: string | null;
  logo_url: string | null;
  primary_color: string;
  stock_policy: 'strict' | 'warning';
  reserve_on_acceptance: boolean;
  auto_availability: boolean;
  count_frequency: 'daily' | 'weekly' | 'monthly' | 'manual';
  notifications_enabled: boolean;
  version: number;
  updated_at: string;
};

export type OrganizationMembership = {
  organization_id: string;
  user_id: string;
  role: 'owner' | 'manager' | 'inventory_manager' | 'cashier' | 'kitchen';
  active: boolean;
  all_branches: boolean;
};
