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
	"fmt"
	"testing"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
)

func newTenant() *khosterv1alpha1.Tenant {
	return &khosterv1alpha1.Tenant{
		ObjectMeta: metav1.ObjectMeta{Name: "alice"},
		Spec: khosterv1alpha1.TenantSpec{Quota: khosterv1alpha1.TenantQuota{
			RequestsCPU:    resource.MustParse("250m"),
			RequestsMemory: resource.MustParse("640Mi"),
			LimitsMemory:   resource.MustParse("1280Mi"),
			Pods:           5,
		}},
	}
}

func TestNamespace(t *testing.T) {
	ns := Namespace(newTenant())
	if ns.Name != "tenant-alice" {
		t.Fatalf("name = %q", ns.Name)
	}
	want := map[string]string{
		"pod-security.kubernetes.io/enforce": "restricted",
		"pod-security.kubernetes.io/warn":    "restricted",
		"pod-security.kubernetes.io/audit":   "restricted",
		TenantLabel:                          "alice",
		ManagedByLabel:                       ManagedByValue,
	}
	for k, v := range want {
		if ns.Labels[k] != v {
			t.Errorf("label %s = %q, want %q", k, ns.Labels[k], v)
		}
	}
}

func TestResourceQuota(t *testing.T) {
	q := ResourceQuota(newTenant())
	if q.Namespace != "tenant-alice" {
		t.Fatalf("namespace = %q", q.Namespace)
	}
	if _, ok := q.Spec.Hard[corev1.ResourceLimitsCPU]; ok {
		t.Error("quota must not set limits.cpu")
	}
	cases := map[corev1.ResourceName]string{
		corev1.ResourceRequestsCPU:    "250m",
		corev1.ResourceRequestsMemory: "640Mi",
		corev1.ResourceLimitsMemory:   "1280Mi",
		corev1.ResourcePods:           "5",
	}
	for name, want := range cases {
		got := q.Spec.Hard[name]
		if got.Cmp(resource.MustParse(want)) != 0 {
			t.Errorf("%s = %s, want %s", name, got.String(), want)
		}
	}
}

func TestNetworkPolicy(t *testing.T) {
	np := NetworkPolicy(newTenant())
	if np.GroupVersionKind() != CiliumNetworkPolicyGVK || np.GetNamespace() != "tenant-alice" {
		t.Fatalf("gvk/namespace = %v %s", np.GroupVersionKind(), np.GetNamespace())
	}
	ingress, _, _ := unstructured.NestedSlice(np.Object, "spec", "ingress")
	if len(ingress) != 2 {
		t.Fatalf("ingress rules = %d, want 2 (host/remote-node, traefik)", len(ingress))
	}
	traefik, _, _ := unstructured.NestedSlice(ingress[1].(map[string]any), "fromEndpoints")
	ns, _, _ := unstructured.NestedString(traefik[0].(map[string]any), "matchLabels", "k8s:io.kubernetes.pod.namespace")
	if ns != "traefik" {
		t.Errorf("second ingress rule allows %q, want traefik", ns)
	}
	ports, _, _ := unstructured.NestedSlice(ingress[1].(map[string]any), "toPorts")
	if len(ports) != 1 || fmt.Sprint(ports[0]) != "map[ports:[map[port:8080 protocol:TCP]]]" {
		t.Errorf("traefik may reach %v, want only TCP 8080", ports)
	}
	egress, _, _ := unstructured.NestedSlice(np.Object, "spec", "egress")
	if len(egress) != 2 {
		t.Fatalf("egress rules = %d, want 2 (dns, world)", len(egress))
	}
	world, _, _ := unstructured.NestedStringSlice(egress[1].(map[string]any), "toEntities")
	if len(world) != 1 || world[0] != "world" {
		t.Errorf("egress entities = %v, want [world]", world)
	}
}
