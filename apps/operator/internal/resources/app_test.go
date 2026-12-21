/*
Copyright 2026.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

package resources

import (
	"testing"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
)

func newApp(typ khosterv1alpha1.AppType) *khosterv1alpha1.App {
	return &khosterv1alpha1.App{
		ObjectMeta: metav1.ObjectMeta{Name: "portfolio", Namespace: "tenant-alice"},
		Spec: khosterv1alpha1.AppSpec{
			Type:     typ,
			Image:    "ghcr.io/example/alice-portfolio@sha256:abc",
			Release:  3,
			Hostname: "portfolio-alice.mdlmr.fr",
			Env:      []khosterv1alpha1.EnvVar{{Name: "SITE_NAME", Value: "Portfolio"}},
		},
	}
}

func TestDeploymentProfiles(t *testing.T) {
	cases := []struct {
		typ      khosterv1alpha1.AppType
		uid      int64
		writable []string
	}{
		{khosterv1alpha1.AppTypeStatic, 101, []string{"/tmp", "/var/cache/nginx"}},
		{khosterv1alpha1.AppTypeReact, 101, []string{"/tmp", "/var/cache/nginx"}},
		{khosterv1alpha1.AppTypeNextJS, 1000, []string{"/tmp", "/app/.next/cache"}},
	}
	for _, tc := range cases {
		t.Run(string(tc.typ), func(t *testing.T) {
			d := Deployment(newApp(tc.typ))
			pod := d.Spec.Template.Spec
			if *pod.SecurityContext.RunAsUser != tc.uid || *pod.SecurityContext.RunAsGroup != tc.uid {
				t.Errorf("uid/gid = %d/%d, want %d", *pod.SecurityContext.RunAsUser, *pod.SecurityContext.RunAsGroup, tc.uid)
			}
			mounts := pod.Containers[0].VolumeMounts
			if len(mounts) != len(tc.writable) {
				t.Fatalf("mounts = %v, want %v", mounts, tc.writable)
			}
			for i, m := range mounts {
				if m.MountPath != tc.writable[i] {
					t.Errorf("mount %d = %s, want %s", i, m.MountPath, tc.writable[i])
				}
			}
		})
	}
}

// The security context is the platform's guarantee that every site passes PSS restricted.
func TestDeploymentSecurity(t *testing.T) {
	d := Deployment(newApp(khosterv1alpha1.AppTypeStatic))
	pod := d.Spec.Template.Spec
	c := pod.Containers[0]

	checks := map[string]bool{
		"no service account token":     !*pod.AutomountServiceAccountToken,
		"pulls with the tenant secret": len(pod.ImagePullSecrets) == 1 && pod.ImagePullSecrets[0].Name == PullSecretName,
		"runAsNonRoot":                 *pod.SecurityContext.RunAsNonRoot,
		"seccomp RuntimeDefault":       pod.SecurityContext.SeccompProfile.Type == corev1.SeccompProfileTypeRuntimeDefault,
		"no privilege escalation":      !*c.SecurityContext.AllowPrivilegeEscalation,
		"read-only root filesystem":    *c.SecurityContext.ReadOnlyRootFilesystem,
		"all capabilities dropped":     len(c.SecurityContext.Capabilities.Drop) == 1 && c.SecurityContext.Capabilities.Drop[0] == "ALL",
		"no cpu limit":                 c.Resources.Limits.Cpu().IsZero(),
		"memory limit 256Mi":           c.Resources.Limits.Memory().String() == "256Mi",
		"image from spec":              c.Image == "ghcr.io/example/alice-portfolio@sha256:abc",
		"env from spec":                len(c.Env) == 1 && c.Env[0].Name == "SITE_NAME",
		"zero-downtime rollout":        d.Spec.Strategy.RollingUpdate.MaxUnavailable.IntVal == 0,
		"probes on the named port":     c.ReadinessProbe.HTTPGet.Port.StrVal == PortName && c.LivenessProbe.HTTPGet.Port.StrVal == PortName,
		"single port 8080 named http":  len(c.Ports) == 1 && c.Ports[0].ContainerPort == 8080 && c.Ports[0].Name == PortName,
	}
	for k, v := range d.Spec.Selector.MatchLabels {
		if d.Spec.Template.Labels[k] != v {
			t.Errorf("selector label %s=%s missing from the pod template", k, v)
		}
	}
	for name, ok := range checks {
		if !ok {
			t.Errorf("deployment check failed: %s", name)
		}
	}
}

func TestIngress(t *testing.T) {
	ing := Ingress(newApp(khosterv1alpha1.AppTypeStatic))
	if *ing.Spec.IngressClassName != "traefik" {
		t.Errorf("ingressClassName = %q", *ing.Spec.IngressClassName)
	}
	if ing.Annotations[TraefikTLSAnno] != "true" {
		t.Error("missing traefik TLS annotation")
	}
	if len(ing.Spec.TLS) != 0 {
		t.Error("tls block must stay empty: Traefik serves the wildcard certificate")
	}
	if _, ok := ing.Annotations["traefik.ingress.kubernetes.io/router.priority"]; ok {
		t.Error("explicit priority is forbidden (homelab catch-all uses priority 1)")
	}
	rule := ing.Spec.Rules[0]
	if rule.Host != "portfolio-alice.mdlmr.fr" || rule.HTTP.Paths[0].Backend.Service.Name != "portfolio" {
		t.Errorf("rule = %+v", rule)
	}
}

func TestService(t *testing.T) {
	s := Service(newApp(khosterv1alpha1.AppTypeStatic))
	if s.Spec.Ports[0].Port != 80 || s.Spec.Ports[0].TargetPort.StrVal != PortName {
		t.Errorf("ports = %+v", s.Spec.Ports)
	}
	if s.Spec.Selector["app.kubernetes.io/name"] != "portfolio" {
		t.Errorf("selector = %v", s.Spec.Selector)
	}
}

func TestExternalSecret(t *testing.T) {
	a := newApp(khosterv1alpha1.AppTypeNextJS)
	es := ExternalSecret(a)
	if es.GetName() != "portfolio-secrets" || es.GetNamespace() != "tenant-alice" {
		t.Errorf("name = %s/%s", es.GetNamespace(), es.GetName())
	}
	spec := es.Object["spec"].(map[string]any)
	store := spec["secretStoreRef"].(map[string]any)
	if store["kind"] != "ClusterSecretStore" || store["name"] != "infisical-tenants" {
		t.Errorf("store = %v", store)
	}
	target := spec["target"].(map[string]any)
	if target["creationPolicy"] != "Owner" || target["deletionPolicy"] != "Retain" {
		t.Errorf("target = %v, want an owned Secret kept when the folder empties", target)
	}
	find := spec["dataFrom"].([]any)[0].(map[string]any)["find"].(map[string]any)
	if find["path"] != "/alice/portfolio" {
		t.Errorf("path = %v, want the folder of the app only", find["path"])
	}
	if es.GetLabels()[ManagedByLabel] != ManagedByValue {
		t.Error("ExternalSecret is not labelled as managed")
	}
}

func TestDeploymentEnvFrom(t *testing.T) {
	a := newApp(khosterv1alpha1.AppTypeNextJS)
	if got := Deployment(a).Spec.Template.Spec.Containers[0].EnvFrom; got != nil {
		t.Errorf("envFrom without secretsRef = %v", got)
	}
	a.Spec.SecretsRef = true
	got := Deployment(a).Spec.Template.Spec.Containers[0].EnvFrom
	if len(got) != 1 || got[0].SecretRef == nil || got[0].SecretRef.Name != "portfolio-secrets" {
		t.Errorf("envFrom = %v", got)
	}
}
