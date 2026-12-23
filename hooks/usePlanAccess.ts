// hooks/usePlanAccess.ts
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../store/AuthContext";
import {
  FeatureKey,
  PLANS_DATA,
  PlanId,
  QuotaKey,
  UserSubscriptionState,
  checkFeatureAccess,
  checkQuotaAccess,
  getUserSubscription,
  syncUserSubscriptionFromCloud,
} from "../lib/subscriptionPlans";

const CLOUD_SYNC_COOLDOWN_MS = 30_000;
let lastCloudSyncKey = "";
let lastCloudSyncAt = 0;
let inFlightCloudSync: Promise<UserSubscriptionState> | null = null;

async function dedupedSyncCloud(
  tenantId: string | null | undefined,
  email: string | null | undefined,
  force = false
): Promise<UserSubscriptionState> {
  const key = `${tenantId || ""}|${(email || "").toLowerCase()}`;
  const now = Date.now();

  if (!force && key === lastCloudSyncKey && now - lastCloudSyncAt < CLOUD_SYNC_COOLDOWN_MS) {
    return getUserSubscription(tenantId, email);
  }

  if (inFlightCloudSync && key === lastCloudSyncKey) {
    return inFlightCloudSync;
  }

  lastCloudSyncKey = key;
  const req = syncUserSubscriptionFromCloud(tenantId, email)
    .then((synced) => {
      lastCloudSyncAt = Date.now();
      return synced;
    })
    .finally(() => {
      if (inFlightCloudSync === req) {
        inFlightCloudSync = null;
      }
    });

  inFlightCloudSync = req;
  return req;
}

export function usePlanAccess() {
  const { tenantId, user, isAdmin } = useAuth();
  const [subscription, setSubscription] = useState<UserSubscriptionState>(() =>
    getUserSubscription(tenantId, user?.email)
  );

  const refreshLocal = useCallback(() => {
    const next = getUserSubscription(tenantId, user?.email);
    setSubscription((prev) =>
      prev.planId === next.planId &&
      prev.status === next.status &&
      prev.isActive === next.isActive &&
      prev.daysRemaining === next.daysRemaining &&
      prev.expiresAt === next.expiresAt &&
      prev.isSuperAdmin === next.isSuperAdmin
        ? prev
        : next
    );
  }, [tenantId, user?.email]);

  const refreshCloud = useCallback(
    async (force = false) => {
      const synced = await dedupedSyncCloud(tenantId, user?.email, force);
      setSubscription((prev) =>
        prev.planId === synced.planId &&
        prev.status === synced.status &&
        prev.isActive === synced.isActive &&
        prev.daysRemaining === synced.daysRemaining &&
        prev.expiresAt === synced.expiresAt &&
        prev.isSuperAdmin === synced.isSuperAdmin
          ? prev
          : synced
      );
    },
    [tenantId, user?.email]
  );

  useEffect(() => {
    refreshLocal();
    void refreshCloud(false);

    const handlePlanUpdated = () => refreshLocal();
    const handleRemotePlanChanged = () => {
      void refreshCloud(true);
    };
    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void refreshCloud(false);
      }
    };

    window.addEventListener("gm_plan_updated", handlePlanUpdated);
    window.addEventListener("gm_users_registry_updated", handlePlanUpdated);
    window.addEventListener("gm_remote_plan_changed", handleRemotePlanChanged);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleFocus);

    return () => {
      window.removeEventListener("gm_plan_updated", handlePlanUpdated);
      window.removeEventListener("gm_users_registry_updated", handlePlanUpdated);
      window.removeEventListener("gm_remote_plan_changed", handleRemotePlanChanged);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleFocus);
    };
  }, [refreshLocal, refreshCloud]);

  const canAccess = useCallback(
    (feature: FeatureKey) => checkFeatureAccess(subscription, feature),
    [subscription]
  );

  const checkQuota = useCallback(
    (quotaType: QuotaKey, currentCount: number) =>
      checkQuotaAccess(subscription, quotaType, currentCount),
    [subscription]
  );

  const isExpired =
    !isAdmin &&
    !subscription.isSuperAdmin &&
    subscription.planId !== "adm" &&
    (!subscription.isActive ||
      subscription.status === "expirado" ||
      (typeof subscription.daysRemaining === "number" && subscription.daysRemaining <= 0));

  const activePlanId: PlanId | "adm" = subscription.planId;
  const activePlanDef =
    activePlanId === "adm" ? null : PLANS_DATA[activePlanId] || PLANS_DATA.intermediario;

  return {
    subscription,
    activePlanId,
    activePlanDef,
    isSuperAdmin: isAdmin || subscription.isSuperAdmin || subscription.planId === "adm",
    isExpired,
    canAccess,
    checkQuota,
    refreshLocal,
    refreshCloud,
  };
}
