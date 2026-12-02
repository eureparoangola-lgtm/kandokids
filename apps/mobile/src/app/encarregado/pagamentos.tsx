import { formatKz, PAYMENT_METHOD_LABELS } from "@kandokids/shared";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Badge, Banner, Button, Card, Field, Loading, Muted, Screen, SectionLabel, Sheet, Title } from "@/components/ui";
import { errorMessage, supabase } from "@/lib/supabase";
import { colors, radius, space } from "@/lib/theme";
import { useRpc } from "@/lib/use-rpc";

interface CompanyBank {
  company_id: string; company_name: string; bank_name: string | null; account_holder: string | null;
  iban: string | null; mcx_express_phone: string | null; instructions: string | null;
}
interface Charge {
  id: string; company_id: string; student_name: string; period_label: string; amount_kz: number; due_date: string;
  status: "pending" | "reported" | "paid"; payment_reference: string | null; rejection_note: string | null;
}

const STATUS: Record<Charge["status"], { label: string; bg: string; fg: string }> = {
  pending: { label: "Por pagar", bg: colors.amberSoft, fg: "#92400E" },
  reported: { label: "A confirmar pela empresa", bg: "#E0E7FF", fg: colors.inkSoft },
  paid: { label: "Paga ✓", bg: colors.greenSoft, fg: colors.green },
};
const METHODS = ["transferencia", "multicaixa_express", "deposito"] as const;

/** Mensalidade do transporte paga diretamente à empresa. */
export default function Payments() {
  const { data, error, loading, reload } = useRpc<{ companies: CompanyBank[]; charges: Charge[] }>("get_my_payments");
  const [paying, setPaying] = useState<Charge | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (loading && !data) return <Loading />;
  const charges = data?.charges ?? [];
  const open = charges.filter((c) => c.status !== "paid");
  const paid = charges.filter((c) => c.status === "paid");

  return (
    <Screen>
      <Title>Pagamentos</Title>
      <Muted>Mensalidade do transporte, paga diretamente à empresa.</Muted>
      {error && <Banner>{error}</Banner>}
      {notice && <Banner kind="success">{notice}</Banner>}
      {charges.length === 0 && <Card><Muted>Ainda não há mensalidades.</Muted></Card>}

      {open.length > 0 && <SectionLabel>Por pagar</SectionLabel>}
      {open.map((c) => <ChargeCard key={c.id} c={c} onPay={() => setPaying(c)} />)}

      {(data?.companies ?? []).map((b) => (
        <BankCard key={b.company_id} b={b} />
      ))}

      {paid.length > 0 && <SectionLabel>Pagas</SectionLabel>}
      {paid.map((c) => <ChargeCard key={c.id} c={c} />)}

      {paying && (
        <PaySheet charge={paying} onClose={() => setPaying(null)}
          onDone={() => { setPaying(null); setNotice("Obrigado! A empresa vai confirmar o pagamento e será avisado."); reload(); }} />
      )}
    </Screen>
  );
}

function ChargeCard({ c, onPay }: { c: Charge; onPay?: () => void }) {
  const st = STATUS[c.status];
  return (
    <Card testID={`mensalidade-${c.student_name}`}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colors.ink }}>{c.student_name.split(" ")[0]} · {c.period_label}</Text>
          <Muted>Até {new Date(c.due_date + "T00:00:00").toLocaleDateString("pt-AO")}</Muted>
        </View>
        <Text style={{ fontSize: 18, fontWeight: "800", color: colors.ink }}>{formatKz(c.amount_kz)}</Text>
      </View>
      <Badge label={st.label} bg={st.bg} fg={st.fg} />
      {c.status === "pending" && c.rejection_note && <Banner>A empresa não confirmou o pagamento anterior: {c.rejection_note}</Banner>}
      {c.status === "reported" && c.payment_reference && <Muted>Referência enviada: {c.payment_reference}</Muted>}
      {c.status === "pending" && onPay && <Button title="Já paguei" variant="brand" onPress={onPay} />}
    </Card>
  );
}

function BankCard({ b }: { b: CompanyBank }) {
  const [copied, setCopied] = useState(false);
  return (
    <Card testID="dados-bancarios">
      <Text style={{ fontSize: 16, fontWeight: "700", color: colors.ink }}>Como pagar a {b.company_name}</Text>
      {b.bank_name && <Muted>Banco: {b.bank_name}{b.account_holder ? ` · ${b.account_holder}` : ""}</Muted>}
      {b.iban && (
        <View style={{ gap: space.xs }}>
          <Text selectable style={{ fontSize: 16, fontWeight: "600", color: colors.text, letterSpacing: 0.5 }}>{b.iban}</Text>
          <Pressable accessibilityRole="button" onPress={async () => { await Clipboard.setStringAsync(b.iban!.replace(/\s/g, "")); setCopied(true); }}>
            <Text style={{ color: colors.inkSoft, fontWeight: "600" }}>{copied ? "IBAN copiado ✓" : "Copiar IBAN"}</Text>
          </Pressable>
        </View>
      )}
      {b.mcx_express_phone && <Text selectable style={{ color: colors.text }}>Multicaixa Express: {b.mcx_express_phone}</Text>}
      {b.instructions && <Muted>{b.instructions}</Muted>}
    </Card>
  );
}

function PaySheet({ charge, onClose, onDone }: { charge: Charge; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<(typeof METHODS)[number]>("transferencia");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("report_tuition_payment", { p_charge_id: charge.id, p_method: method, p_reference: reference || null });
    setBusy(false);
    if (err) return setError(errorMessage(err));
    onDone();
  }

  return (
    <Sheet visible title={`Pagamento de ${formatKz(charge.amount_kz)}`} onClose={onClose}>
      <Muted>{charge.student_name.split(" ")[0]} · {charge.period_label}. Como pagou?</Muted>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {METHODS.map((m) => (
          <Pressable key={m} accessibilityRole="radio" accessibilityState={{ checked: method === m }} onPress={() => setMethod(m)}
            style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.pill, borderWidth: 2, borderColor: method === m ? colors.ink : colors.border }}>
            <Text style={{ color: colors.ink, fontWeight: "600" }}>{PAYMENT_METHOD_LABELS[m]}</Text>
          </Pressable>
        ))}
      </View>
      <Field label="Referência ou nº do comprovativo" value={reference} onChangeText={setReference} placeholder="ex.: TRF-123456" />
      {error && <Banner>{error}</Banner>}
      <Button title="Avisar a empresa" variant="brand" loading={busy} onPress={submit} />
    </Sheet>
  );
}
