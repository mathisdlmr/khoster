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

package controller

import (
	"context"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/meta"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/types"
	"sigs.k8s.io/controller-runtime/pkg/reconcile"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
	"github.com/mathisdlmr/khoster/apps/operator/internal/resources"
)

var _ = Describe("Tenant controller", func() {
	ctx := context.Background()

	reconcileTenant := func(name string) {
		r := &TenantReconciler{Client: k8sClient, Scheme: k8sClient.Scheme()}
		_, err := r.Reconcile(ctx, reconcile.Request{NamespacedName: types.NamespacedName{Name: name}})
		Expect(err).NotTo(HaveOccurred())
	}

	It("creates the namespace, quota, limit range and network policy, all owned by the tenant", func() {
		tenant := &khosterv1alpha1.Tenant{ObjectMeta: metav1.ObjectMeta{Name: "alice"}}
		Expect(k8sClient.Create(ctx, tenant)).To(Succeed())
		reconcileTenant("alice")

		ns := &corev1.Namespace{}
		Expect(k8sClient.Get(ctx, types.NamespacedName{Name: "tenant-alice"}, ns)).To(Succeed())
		Expect(ns.Labels).To(HaveKeyWithValue("pod-security.kubernetes.io/enforce", "restricted"))
		Expect(ns.Labels).To(HaveKeyWithValue(resources.TenantLabel, "alice"))
		Expect(metav1.IsControlledBy(ns, tenant)).To(BeTrue())

		quota := &corev1.ResourceQuota{}
		Expect(k8sClient.Get(ctx, types.NamespacedName{Name: resources.QuotaName, Namespace: "tenant-alice"}, quota)).To(Succeed())
		// CRD defaults applied by the apiserver
		Expect(quota.Spec.Hard.Pods().Value()).To(Equal(int64(5)))
		Expect(quota.Spec.Hard.Name(corev1.ResourceLimitsMemory, "").String()).To(Equal("1280Mi"))

		lr := &corev1.LimitRange{}
		Expect(k8sClient.Get(ctx, types.NamespacedName{Name: resources.LimitRangeName, Namespace: "tenant-alice"}, lr)).To(Succeed())

		np := &unstructured.Unstructured{}
		np.SetGroupVersionKind(resources.CiliumNetworkPolicyGVK)
		Expect(k8sClient.Get(ctx, types.NamespacedName{Name: resources.NetworkPolicyName, Namespace: "tenant-alice"}, np)).To(Succeed())
		Expect(metav1.IsControlledBy(np, tenant)).To(BeTrue())

		Expect(k8sClient.Get(ctx, types.NamespacedName{Name: "alice"}, tenant)).To(Succeed())
		Expect(tenant.Status.Namespace).To(Equal("tenant-alice"))
		Expect(meta.IsStatusConditionTrue(tenant.Status.Conditions, ConditionReady)).To(BeTrue())
	})

	It("restores a quota edited by hand", func() {
		quota := &corev1.ResourceQuota{}
		key := types.NamespacedName{Name: resources.QuotaName, Namespace: "tenant-alice"}
		Expect(k8sClient.Get(ctx, key, quota)).To(Succeed())
		quota.Spec.Hard[corev1.ResourcePods] = *resourceQuantity("50")
		Expect(k8sClient.Update(ctx, quota)).To(Succeed())

		reconcileTenant("alice")
		Expect(k8sClient.Get(ctx, key, quota)).To(Succeed())
		Expect(quota.Spec.Hard.Pods().Value()).To(Equal(int64(5)))
	})

	It("refuses to take over a namespace it did not create", func() {
		Expect(k8sClient.Create(ctx, &corev1.Namespace{ObjectMeta: metav1.ObjectMeta{Name: "tenant-bob"}})).To(Succeed())
		tenant := &khosterv1alpha1.Tenant{ObjectMeta: metav1.ObjectMeta{Name: "bob"}}
		Expect(k8sClient.Create(ctx, tenant)).To(Succeed())
		reconcileTenant("bob")

		Expect(k8sClient.Get(ctx, types.NamespacedName{Name: "bob"}, tenant)).To(Succeed())
		cond := meta.FindStatusCondition(tenant.Status.Conditions, ConditionReady)
		Expect(cond.Status).To(Equal(metav1.ConditionFalse))
		Expect(cond.Reason).To(Equal("Conflict"))
	})

	It("rejects a name that is not a user slug", func() {
		bad := &khosterv1alpha1.Tenant{ObjectMeta: metav1.ObjectMeta{Name: "not-a-slug"}}
		Expect(k8sClient.Create(ctx, bad)).NotTo(Succeed())
	})
})

func resourceQuantity(s string) *resource.Quantity {
	q := resource.MustParse(s)
	return &q
}
