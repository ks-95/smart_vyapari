import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { PublicOnly, RequireActiveMember, RequireNoShop, RequirePermission } from '@/features/auth/guards';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { ShopSetupPage } from '@/features/auth/ShopSetupPage';
import { DeactivatedPage } from '@/features/auth/DeactivatedPage';
import { EmployeesPage } from '@/features/employees/EmployeesPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { ManufacturersPage } from '@/features/manufacturers/ManufacturersPage';
import { CategoriesPage } from '@/features/categories/CategoriesPage';
import { AddStockPage } from '@/features/stock-entry/AddStockPage';
import { BarcodePage } from '@/features/barcode/BarcodePage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { ReportsPage } from '@/features/reports/ReportsPage';

export const router = createBrowserRouter([
  {
    element: <PublicOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  {
    element: <RequireNoShop />,
    children: [{ path: '/setup-shop', element: <ShopSetupPage /> }],
  },
  { path: '/deactivated', element: <DeactivatedPage /> },
  {
    element: <RequireActiveMember />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'inventory', element: <InventoryPage /> },
          { path: 'add-stock', element: <AddStockPage /> },
          { path: 'barcode', element: <BarcodePage /> },
          { path: 'manufacturers', element: <ManufacturersPage /> },
          {
            path: 'categories',
            element: (
              <RequirePermission permission="catalog.manage">
                <CategoriesPage />
              </RequirePermission>
            ),
          },
          {
            path: 'employees',
            element: (
              <RequirePermission permission="employees.manage">
                <EmployeesPage />
              </RequirePermission>
            ),
          },
          {
            path: 'reports',
            element: (
              <RequirePermission permission="reports.view">
                <ReportsPage />
              </RequirePermission>
            ),
          },
          { path: 'settings', element: <SettingsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
