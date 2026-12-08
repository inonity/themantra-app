"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { AccountSection } from "@/components/settings/account-section";
import { RoleSection } from "@/components/settings/role-section";
import { PaymentPreferencesSection } from "@/components/settings/payment-preferences-section";
import { PayoutDetailsSection } from "@/components/settings/payout-details-section";
import { McpSection } from "@/components/settings/mcp-section";
import { MessageTemplatesSection } from "@/components/settings/message-templates-section";
import { mcpAllowedForRole } from "@/lib/mcp";
import { Skeleton } from "@/components/ui/skeleton";

function SettingsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-4 w-64" />
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}

export function SettingsClient({ appOrigin }: { appOrigin: string }) {
  const settingsData = useQuery(api.users.getSettingsData);

  if (settingsData === undefined) {
    return <SettingsSkeleton />;
  }

  if (settingsData === null) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-muted-foreground">Not authenticated</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="text-muted-foreground">
          Manage your account and view your role details.
        </p>
      </div>

      <AccountSection user={settingsData.user} />
      <RoleSection data={settingsData} />
      {(settingsData.user.role === "agent" ||
        settingsData.user.role === "sales") && (
        <>
          <PaymentPreferencesSection
            agentProfile={settingsData.agentProfile}
            paymentQrUrl={settingsData.paymentQrUrl}
          />
          <PayoutDetailsSection
            agentProfile={settingsData.agentProfile}
            payoutQrUrl={settingsData.payoutQrUrl}
          />
        </>
      )}

      <MessageTemplatesSection />

      {mcpAllowedForRole(settingsData.user.role) && (
        <McpSection appOrigin={appOrigin} />
      )}
    </div>
  );
}
