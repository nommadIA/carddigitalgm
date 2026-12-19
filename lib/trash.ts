import { supabase } from "./supabase";

type TableName = "clients" | "budgets" | "expenses" | "shopping_items";

async function requireUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!data?.user) throw new Error("Usuário não autenticado");
  return data.user;
}

async function requireTenantContext() {
  await requireUser();
  const tenantId = localStorage.getItem("tenant_id");
  if (!tenantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
    throw new Error("Empresa ativa não encontrada.");
  }

  // O valor do navegador é apenas uma indicação; o banco confirma o papel real.
  const { data: isAdmin, error } = await supabase.rpc("is_tenant_admin", {
    p_tenant_id: tenantId,
  });
  if (error) throw error;
  if (isAdmin !== true) throw new Error("Somente o administrador da empresa pode esvaziar a lixeira.");
  return tenantId;
}

export async function softDelete(table: TableName, id: string) {
  const user = await requireUser();

  const payload: any = {
    deleted_at: new Date().toISOString(),
  };

  if (table === "expenses") {
    payload.deleted_by = user.id;
  }

  const { error } = await supabase
    .from(table)
    .update(payload)
    .eq("id", id);

  if (error) throw error;
}

export async function restore(table: TableName, id: string) {
  await requireUser();

  const payload: any = {
    deleted_at: null,
  };

  if (table === "expenses") {
    payload.deleted_by = null;
  }

  const { error } = await supabase
    .from(table)
    .update(payload)
    .eq("id", id);

  if (error) throw error;
}

export async function hardDeleteClient(id: string, password: string) {
  await requireUser();

  const { data, error } = await supabase.rpc("hard_delete_client", {
    p_client_id: id,
    p_password: password,
  });

  if (error) throw error;
  if (data !== "ok") throw new Error("Falha ao excluir definitivamente.");
}

export async function hardDeleteBudget(id: string, password: string) {
  await requireUser();

  const { data, error } = await supabase.rpc("hard_delete_budget", {
    p_budget_id: id,
    p_password: password,
  });

  if (error) throw error;
  if (data !== "ok") throw new Error("Falha ao excluir definitivamente.");
}

export async function hardDeleteExpense(id: string, password: string) {
  await requireUser();

  const { error } = await supabase.rpc("hard_delete_expense", {
    p_expense_id: id,
    p_password: password,
  });

  if (error) throw error;
}

export async function setSecurityPassword(novaSenhaDigitada: string) {
  await requireUser();

  const { error } = await supabase.rpc("set_delete_password", {
    new_pass: novaSenhaDigitada,
  });

  if (error) throw error;
}

// Esvazia a lixeira somente da empresa ativa.
export async function hardDeleteTrash(senhaDigitada: string) {
  const tenantId = await requireTenantContext();
  const { error } = await supabase.rpc("hard_delete_tenant_trash", {
    p_tenant_id: tenantId,
    pin: senhaDigitada,
  });
  if (error) throw error;
}

// Esvazia só lixeira de clientes da empresa ativa.
export async function hardDeleteClientsTrash(pass: string) {
  const tenantId = await requireTenantContext();
  const { error } = await supabase.rpc("hard_delete_clients_trash", {
    p_tenant_id: tenantId,
    pin: pass,
  });
  if (error) throw error;
}

// Esvazia só lixeira de orçamentos da empresa ativa.
export async function hardDeleteBudgetsTrash(pass: string) {
  const tenantId = await requireTenantContext();
  const { error } = await supabase.rpc("hard_delete_budgets_trash", {
    p_tenant_id: tenantId,
    pin: pass,
  });
  if (error) throw error;
}

// Esvazia só lixeira de despesas da empresa ativa.
export async function hardDeleteExpensesTrash(pass: string) {
  const tenantId = await requireTenantContext();
  const { error } = await supabase.rpc("hard_delete_expenses_trash", {
    p_tenant_id: tenantId,
    pin: pass,
  });
  if (error) throw error;
}