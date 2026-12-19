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

// Package resources builds the Kubernetes objects derived from Tenant and App specs.
// Every function here is pure: no client, no cluster, testable in a table.
package resources

import (
	"strconv"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
)

const (
	ManagedByLabel = "app.kubernetes.io/managed-by"
	ManagedByValue = "khoster-operator"
	TenantLabel    = "khoster.mdlmr.fr/tenant"
	AppLabel       = "khoster.mdlmr.fr/app"

	NamespacePrefix   = "tenant-"
	QuotaName         = "tenant-quota"
	LimitRangeName    = "tenant-limits"
	NetworkPolicyName = "tenant-isolation"
)

// CiliumNetworkPolicyGVK is handled as unstructured: importing cilium's Go module is not worth its dependency tree.
var CiliumNetworkPolicyGVK = schema.GroupVersionKind{Group: "cilium.io", Version: "v2", Kind: "CiliumNetworkPolicy"}

// NamespaceName returns the namespace owned by a tenant.
func NamespaceName(tenant string) string { return NamespacePrefix + tenant }

func tenantLabels(tenant string) map[string]string {
	return map[string]string{ManagedByLabel: ManagedByValue, TenantLabel: tenant}
}

// Namespace returns the tenant namespace, with Pod Security Standards enforced at restricted.
func Namespace(t *khosterv1alpha1.Tenant) *corev1.Namespace {
	labels := tenantLabels(t.Name)
	for _, mode := range []string{"enforce", "warn", "audit"} {
		labels["pod-security.kubernetes.io/"+mode] = "restricted"
	}
	return &corev1.Namespace{ObjectMeta: metav1.ObjectMeta{Name: NamespaceName(t.Name), Labels: labels}}
}

// ResourceQuota caps the tenant. No limits.cpu: the homelab never limits CPU.
func ResourceQuota(t *khosterv1alpha1.Tenant) *corev1.ResourceQuota {
	q := t.Spec.Quota
	return &corev1.ResourceQuota{
		ObjectMeta: metav1.ObjectMeta{Name: QuotaName, Namespace: NamespaceName(t.Name), Labels: tenantLabels(t.Name)},
		Spec: corev1.ResourceQuotaSpec{Hard: corev1.ResourceList{
			corev1.ResourceRequestsCPU:    q.RequestsCPU,
			corev1.ResourceRequestsMemory: q.RequestsMemory,
			corev1.ResourceLimitsMemory:   q.LimitsMemory,
			corev1.ResourcePods:           *resource.NewQuantity(int64(q.Pods), resource.DecimalSI),
		}},
	}
}

// LimitRange gives defaults to containers that declare no resources, so the quota never rejects them.
func LimitRange(t *khosterv1alpha1.Tenant) *corev1.LimitRange {
	return &corev1.LimitRange{
		ObjectMeta: metav1.ObjectMeta{Name: LimitRangeName, Namespace: NamespaceName(t.Name), Labels: tenantLabels(t.Name)},
		Spec: corev1.LimitRangeSpec{Limits: []corev1.LimitRangeItem{{
			Type:           corev1.LimitTypeContainer,
			DefaultRequest: corev1.ResourceList{corev1.ResourceCPU: AppCPURequest, corev1.ResourceMemory: AppMemoryRequest},
			Default:        corev1.ResourceList{corev1.ResourceMemory: AppMemoryLimit},
		}}},
	}
}

func cnpPort(port, protocol string) map[string]any {
	return map[string]any{"port": port, "protocol": protocol}
}

// NetworkPolicy isolates the tenant: ingress only from Traefik (on the http port) and the kubelet,
// egress only to DNS and the Internet. Other tenants, khoster, monitoring and the API server are denied.
// The LAN, tailnet and NAS are already denied cluster-wide by the homelab.
func NetworkPolicy(t *khosterv1alpha1.Tenant) *unstructured.Unstructured {
	u := &unstructured.Unstructured{Object: map[string]any{
		"metadata": map[string]any{
			"name":      NetworkPolicyName,
			"namespace": NamespaceName(t.Name),
		},
		"spec": map[string]any{
			"endpointSelector": map[string]any{},
			"ingress": []any{
				map[string]any{"fromEntities": []any{"host", "remote-node"}},
				// Traefik reaches the sites on their container port only (Service 80 → http 8080).
				map[string]any{
					"fromEndpoints": []any{map[string]any{
						"matchLabels": map[string]any{"k8s:io.kubernetes.pod.namespace": "traefik"},
					}},
					"toPorts": []any{map[string]any{"ports": []any{
						cnpPort(strconv.Itoa(ContainerPort), "TCP"),
					}}},
				},
			},
			"egress": []any{
				map[string]any{
					"toEndpoints": []any{map[string]any{"matchLabels": map[string]any{
						"k8s:io.kubernetes.pod.namespace": "kube-system",
						"k8s:k8s-app":                     "kube-dns",
					}}},
					"toPorts": []any{map[string]any{"ports": []any{
						cnpPort("53", "UDP"),
						cnpPort("53", "TCP"),
					}}},
				},
				map[string]any{"toEntities": []any{"world"}},
			},
		},
	}}
	u.SetGroupVersionKind(CiliumNetworkPolicyGVK)
	u.SetLabels(tenantLabels(t.Name))
	return u
}
