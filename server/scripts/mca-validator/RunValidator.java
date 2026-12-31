import java.lang.reflect.*;
import java.util.*;
/**
 * Runs MCA's XBRL validation tool (the jar inside its XBRL.exe) on instance documents, without its window:
 * the tool's own start-up (taxonomy chosen as if picked in its first window), then the same steps as its
 * File → Open: schema and calculation checks, then MCA's business rules. Prints every error and the count.
 * Works for both MCA tools: the costing tool (classes under com.tcs.xbrl) and the main XBRL tool (com.mca.xbrl).
 * Usage (see run.sh): java ... RunValidator <taxonomy code: CAR2019, CNI2016, INDAS2017> <instance.xml>...
 * Dev / QA only: the tool itself is MCA's and is never committed or deployed.
 */
public class RunValidator {
  static String TAX;
  public static void main(String[] args) throws Exception {
    TAX = args[0];
    String[] a = java.util.Arrays.copyOfRange(args, 1, args.length);
    Class<?> lw = Class.forName("in.gov.mca.gui.LoadWindow");
    Field sel = lw.getDeclaredField("isSelected"); sel.setAccessible(true);
    Field item = lw.getDeclaredField("selectedItem"); item.setAccessible(true);
    Thread t = new Thread(() -> { try { while (true) { item.set(null, TAX); sel.set(null, Boolean.TRUE); Thread.sleep(100); } } catch (Exception e) { } });
    t.setDaemon(true); t.start();
    // Message boxes the tool shows (taxonomy loaded, warnings): print what they say and close them, as clicking OK would.
    Thread d = new Thread(() -> { try { while (true) {
      for (java.awt.Window w : java.awt.Window.getWindows())
        if (w instanceof javax.swing.JDialog && w.isVisible()) {
          javax.swing.JOptionPane p = find((javax.swing.JDialog) w);
          System.out.println("DIALOG: " + (p != null ? String.valueOf(p.getMessage()).replace('\n', ' ') : ((javax.swing.JDialog) w).getTitle()));
          javax.swing.SwingUtilities.invokeLater(() -> { if (p != null) p.setValue(javax.swing.JOptionPane.OK_OPTION); w.setVisible(false); w.dispose(); });
        }
      Thread.sleep(300); } } catch (Exception e) { } });
    d.setDaemon(true); d.start();
    String base = cls("com.mca.xbrl.LinkBaseModel") != null ? "com.mca.xbrl" : "com.tcs.xbrl";
    cls(base + ".light.XBRLProcessorForPDF").getField("selectedTaxonomyLight").set(null, TAX);
    Class<?> starter = Class.forName("in.gov.mca.gui.Starter");   // runs the tool's own start-up with the chosen taxonomy
    System.out.println("\nTAXONOMY " + starter.getField("selectedTaxonomy").get(null));
    Class<?> bv = Class.forName("in.gov.mca.business.BusinessValidator");
    for (String f : a) {
      Object m = starter.getField("model").get(null);
      m.getClass().getMethod("clearInstanceMaps").invoke(m);
      try {
        m.getClass().getMethod("startProcessingInstance", String.class).invoke(m, f);
        bv.getMethod("clear").invoke(null);
        bv.getMethod("createDataModel").invoke(null);
        bv.getMethod("checkBusinessRules").invoke(null);
      } catch (InvocationTargetException e) {
        System.out.println("STOPPED: " + e.getCause());
      }
      System.out.println("\n=== " + f);
      List<?> errs = (List<?>) m.getClass().getMethod("getErrors").invoke(m);
      int i = 0;
      for (Object e : errs) System.out.println((++i) + ") " + e);
      System.out.println("ERRORS: " + errs.size());
    }
    System.exit(0);
  }
  static javax.swing.JOptionPane find(java.awt.Container c) {
    for (java.awt.Component k : c.getComponents()) {
      if (k instanceof javax.swing.JOptionPane) return (javax.swing.JOptionPane) k;
      if (k instanceof java.awt.Container) { javax.swing.JOptionPane p = find((java.awt.Container) k); if (p != null) return p; }
    }
    return null;
  }
  static Class<?> cls(String n) { try { return Class.forName(n, false, RunValidator.class.getClassLoader()); } catch (ClassNotFoundException e) { return null; } }
}
