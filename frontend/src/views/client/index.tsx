import { AnimatedBackground } from "@atoms/animated-background";
import { Confetti } from "@atoms/confetti";
import { useAuth } from "@features/auth/state/use-auth";
import { useWebsockets } from "@features/auth/state/use-sockets";
import { DidCreateCompanyOrSignupAtom } from "@features/clients/state/store";
import {
  useClients,
  useCurrentClient,
} from "@features/clients/state/use-clients";
import { useCustomersConfiguration } from "@features/customers/configuration";
import { ROUTES, getRoute, useRoutes } from "@features/routes";
import { useTagConfiguration } from "@features/tags/configuration";
import { useNavigationHistory } from "@features/utils/hooks/use-navigation-history";
import { Modals } from "@views/modals";
import { useEffect } from "react";
import { Navigate, Outlet, Route, useNavigate } from "react-router-dom";
import { useRecoilState, useRecoilValue } from "recoil";
import { twMerge } from "tailwind-merge";
import { DevPage } from "./_dev";
import { AdminTenantsPage } from "./admin";
import { AdminTenantPage } from "./admin/tenant";
import { Header, ResponsiveMenuAtom } from "./_layout/header";
import { SecondSideBar } from "./_layout/second-sidebar";
import { SideBar } from "./_layout/sidebar";
import { AccountClientsPage } from "./account/clients";
import { AccountNotificationsPage } from "./account/notifications";
import { AccountPage } from "./account/profil";
import { SecurityPage } from "./account/security";
import { AccountingPage } from "./modules/accounting";
import { AccountingTransactionsEditPage } from "./modules/accounting/edit";
import { AccountingTransactionsViewPage } from "./modules/accounting/view";
import { ArticlesPage } from "./modules/articles";
import { ArticlesEditPage } from "./modules/articles/edit";
import { ArticlesViewPage } from "./modules/articles/view";
import { ContactsPage } from "./modules/contacts";
import { ContactsEditPage } from "./modules/contacts/edit";
import { ContactsViewPage } from "./modules/contacts/view";
import { CRMPage } from "./modules/crm";
import { CRMEditPage } from "./modules/crm/edit";
import { CRMViewPage } from "./modules/crm/view";
import { DashboardHomePage } from "./modules/dashboard";
import { InvoicesPage } from "./modules/invoices";
import { QuoteFromItems } from "./modules/invoices/create-from-items";
import { InvoicesEditPage } from "./modules/invoices/edit";
import { InvoicesViewPage } from "./modules/invoices/view";
import { FurnishQuotesPage } from "./modules/invoices/view/furnish-quotes";
import { ReceivedEInvoicesPage } from "./modules/e-invoices/received";
import { ReceivedEInvoiceViewPage } from "./modules/e-invoices/view";
import { NotificationsPage } from "./modules/notifications";
import { ServicePage } from "./modules/service";
import { ServiceItemsEditPage } from "./modules/service/edit";
import { ServiceItemsViewPage } from "./modules/service/view";
import { StatisticsPage } from "./modules/statistics";
import { StockPage } from "./modules/stock";
import { StockItemsEditPage } from "./modules/stock/edit";
import { StockItemsFromPage } from "./modules/stock/from";
import { StockItemsViewPage } from "./modules/stock/view";
import { FinalizeCompanyView } from "./no-client/finalize";
import { NoClientView } from "./no-client";
import { ApiPage } from "./settings/api";
import { AccountingSettingsPage } from "./settings/accounting";
import { BankAccountsPage } from "./settings/bank-accounts";
import { CompanyPage } from "./settings/company";
import { EInvoicingPage } from "./settings/e-invoicing";
import { FieldsPage } from "./settings/fields";
import { ImportExportPage } from "./settings/import";
import { InvoicesSettingsPage } from "./settings/invoices";
import { CompanyPlanPage } from "./settings/plan";
import { PreferencesPage } from "./settings/preferences";
import { StockLocationsPage } from "./settings/stock-locations";
import { StockAndServicesPreferences } from "./settings/stock-services";
import { TagsPage } from "./settings/tags";
import { CompanyUsersPage } from "./settings/users";
import { useInvoiceMaps } from "@/features/invoices/hooks/use-invoice-maps";

export const BackOfficeRoutes = () => {
  return (
    <>
      <Route path={ROUTES.JoinCompany} element={<NoClientView />} />
      <Route path={ROUTES.CreateCompany} element={<NoClientView create />} />
      <Route element={<Layout />}>
        <Route
          path={ROUTES.Account}
          element={<NavigateGetRoute to={ROUTES.AccountProfile} />}
        />
        <Route path={ROUTES.AccountProfile} element={<AccountPage />} />
        <Route path={ROUTES.AccountClients} element={<AccountClientsPage />} />
        <Route
          path={ROUTES.AccountNotifications}
          element={<AccountNotificationsPage />}
        />
        <Route path={ROUTES.AccountSecurity} element={<SecurityPage />} />

        <Route path={ROUTES.Home} element={<DashboardHomePage />} />
        <Route path={ROUTES.Notifications} element={<NotificationsPage />} />
        <Route
          path={ROUTES.NotificationsPreview}
          element={<NotificationsPage />}
        />
        <Route path={ROUTES.Statistics} element={<StatisticsPage />} />

        <Route path={ROUTES.Contacts} element={<ContactsPage />} />
        <Route path={ROUTES.ContactsView} element={<ContactsViewPage />} />
        <Route path={ROUTES.ContactsEdit} element={<ContactsEditPage />} />

        <Route path={ROUTES.ServiceItems} element={<ServicePage />} />
        <Route
          path={ROUTES.ServiceItemsView}
          element={<ServiceItemsViewPage />}
        />
        <Route
          path={ROUTES.ServiceItemsEdit}
          element={<ServiceItemsEditPage />}
        />

        <Route path={ROUTES.Accounting} element={<AccountingPage />} />
        <Route
          path={ROUTES.AccountingView}
          element={<AccountingTransactionsViewPage />}
        />
        <Route
          path={ROUTES.AccountingEdit}
          element={<AccountingTransactionsEditPage />}
        />

        <Route path={ROUTES.Products} element={<ArticlesPage />} />
        <Route path={ROUTES.ProductsView} element={<ArticlesViewPage />} />
        <Route path={ROUTES.ProductsEdit} element={<ArticlesEditPage />} />

        <Route path={ROUTES.Stock} element={<StockPage />} />
        <Route path={ROUTES.StockView} element={<StockItemsViewPage />} />
        <Route path={ROUTES.StockEdit} element={<StockItemsEditPage />} />
        <Route path={ROUTES.StockEditFrom} element={<StockItemsFromPage />} />

        <Route path={ROUTES.Invoices} element={<InvoicesPage />} />
        <Route path={ROUTES.InvoicesView} element={<InvoicesViewPage />} />
        <Route path={ROUTES.InvoicesEdit} element={<InvoicesEditPage />} />
        <Route path={ROUTES.FurnishQuotes} element={<FurnishQuotesPage />} />
        <Route path={ROUTES.InvoicesFromItems} element={<QuoteFromItems />} />

        <Route
          path={ROUTES.ReceivedEInvoices}
          element={<ReceivedEInvoicesPage />}
        />
        <Route
          path={ROUTES.ReceivedEInvoicesView}
          element={<ReceivedEInvoiceViewPage />}
        />

        <Route
          path={ROUTES.Settings}
          element={<NavigateGetRoute to={ROUTES.SettingsPreferences} />}
        />
        <Route
          path={ROUTES.SettingsInvoices}
          element={<InvoicesSettingsPage />}
        />
        <Route
          path={ROUTES.SettingsPreferences}
          element={<PreferencesPage />}
        />
        <Route
          path={ROUTES.SettingsStockServices}
          element={<StockAndServicesPreferences />}
        />
        <Route path={ROUTES.SettingsTags} element={<TagsPage />} />
        <Route path={ROUTES.SettingsCustomFields} element={<FieldsPage />} />
        <Route path={ROUTES.SettingsCompany} element={<CompanyPage />} />
        <Route path={ROUTES.SettingsUsers} element={<CompanyUsersPage />} />
        <Route path={ROUTES.SettingsBilling} element={<CompanyPlanPage />} />
        <Route
          path={ROUTES.SettingsStockLocations}
          element={<StockLocationsPage />}
        />
        <Route
          path={ROUTES.SettingsAccounting}
          element={<AccountingSettingsPage />}
        />
        <Route
          path={ROUTES.SettingsBankAccounts}
          element={<BankAccountsPage />}
        />
        <Route path={ROUTES.SettingsEInvoicing} element={<EInvoicingPage />} />
        <Route path={ROUTES.SettingsImport} element={<ImportExportPage />} />
        <Route path={ROUTES.SettingsApi} element={<ApiPage />} />

        <Route path={ROUTES.CRM} element={<CRMPage />} />
        <Route path={ROUTES.CRMView} element={<CRMViewPage />} />
        <Route path={ROUTES.CRMEdit} element={<CRMEditPage />} />

        <Route path={ROUTES.DevPage} element={<DevPage />} />

        <Route path={ROUTES.AdminTenants} element={<AdminTenantsPage />} />
        <Route path={ROUTES.AdminTenantsView} element={<AdminTenantPage />} />
      </Route>
    </>
  );
};

export const Layout = () => {
  const { user, logout } = useAuth();
  const { client, clients, loading } = useClients();
  const navigate = useNavigate();
  const mustJoinCompany = !!user?.id && !loading && clients.length === 0;

  useEffect(() => {
    if (!user?.id) logout();
    else if (mustJoinCompany) navigate(ROUTES.JoinCompany);
  }, [user?.id, mustJoinCompany]);

  if (!user?.id || clients.length === 0) return <></>;

  // Nothing else can be used (nor is answered by the server) until then
  if (client?.client?.onboarding?.status === "pending") {
    return <FinalizeCompanyView />;
  }

  return <AppLayout />;
};

const AppLayout = () => {
  useCustomersConfiguration();
  useTagConfiguration();
  const { maps } = useInvoiceMaps();

  const [menuOpen, setMenuOpen] = useRecoilState(ResponsiveMenuAtom);
  useNavigationHistory();
  useWebsockets();
  const { client } = useClients();
  const afterSignupOrNewCompany = useRecoilValue(DidCreateCompanyOrSignupAtom);
  useRoutes();

  // Used for useRedirectToApp
  useEffect(() => {
    if (client?.client_id) localStorage.setItem("client_id", client?.client_id);
  }, [client?.client_id]);

  if (!Object.keys(maps?.units || {})?.length) {
    return <></>;
  }

  return (
    <>
      {afterSignupOrNewCompany && <Confetti />}
      <div
        className={twMerge(
          "sm:overflow-auto overflow-hidden relative flex w-full grow flex-row bg-slate-50 dark:bg-slate-950 h-screen intro-animated-root z-10",
          afterSignupOrNewCompany ? "fade-in-slow" : "",
        )}
      >
        <SideBar />
        <div
          className={
            "z-0 transition-all grow flex flex-col sm:ml-64 print:ml-0"
          }
          style={{
            transform: menuOpen ? "translateX(80px)" : "translateX(0)",
          }}
        >
          <Header />
          <div
            className={twMerge(
              "max-w-[100vw] grow flex min-h-0 border-t sm:border shadow-sm bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-700 print:mx-0 sm:mb-2 rounded",
              menuOpen ? "sm:ml-64" : "sm:mr-2 sm:ml-0",
            )}
            onClick={() => setMenuOpen(false)}
          >
            <SecondSideBar />
            <div
              className={
                "grow flex min-h-0 transition-all " +
                (menuOpen ? " opacity-25 pointer-events-none " : "opacity-100 ")
              }
            >
              <Outlet />
            </div>
          </div>
        </div>
      </div>
      <Modals />
      <AnimatedBackground />
    </>
  );
};

export const NavigateGetRoute = ({ to }: { to: string }) => {
  useCurrentClient();
  return <Navigate to={getRoute(to)} />;
};
