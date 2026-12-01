import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Image } from "expo-image";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";
import { Banner, Button, Field, Screen } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { colors, space } from "@/lib/theme";

export default function Login() {
  const { session, signIn } = useAuth();
  const { confirmado } = useLocalSearchParams<{ confirmado?: string }>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session) return <Redirect href="/" />;

  async function submit() {
    setBusy(true);
    setError(await signIn(email, password));
    setBusy(false);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.ink }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={{ paddingTop: 72, paddingBottom: space.xxl, alignItems: "center", gap: space.sm }}>
        <View style={{ width: 96, height: 96, borderRadius: 24, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", padding: 10 }}>
          <Image source={require("@/assets/images/logo-icon.png")} style={{ width: "100%", height: "100%" }} contentFit="contain" accessibilityIgnoresInvertColors />
        </View>
        <Image source={require("@/assets/images/wordmark-light.png")} style={{ width: 200, height: 32, marginTop: space.sm }} contentFit="contain"
          accessibilityLabel="Kando Kids" />
        <Text style={{ color: "#CBD5E1", fontSize: 15 }}>O seu filho, sempre na viatura certa.</Text>
      </View>
      <View style={{ flex: 1, backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
        <Screen>
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
          <Field label="Palavra-passe" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" onSubmitEditing={submit} />
          {confirmado && !error && <Banner kind="success">Email confirmado! Entre com o seu email e palavra-passe.</Banner>}
          {error && <Banner>{error}</Banner>}
          <Button title="Entrar" onPress={submit} loading={busy} disabled={!email || !password} />
          <Button title="Tenho um código de convite" variant="ghost" onPress={() => router.push("/registo")} />
        </Screen>
      </View>
    </KeyboardAvoidingView>
  );
}
