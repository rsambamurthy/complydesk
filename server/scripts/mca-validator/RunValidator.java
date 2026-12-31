import java.lang.reflect.*;
import java.util.*;
/**
 * Runs MCA's XBRL validation tool (the jar inside its XBRL.exe) on instance documents, without its window:
 * the tool's own start-up (taxonomy chosen as if picked in its first window), then the same steps as its
 * File → Open: schema and calculation checks, then MCA's business rules. Prints every error and the count.
 * Usage (see run.sh): java ... RunValidator <taxonomy code, e.g. CAR2019> <instance.xml>...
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
    com.tcs.xbrl.light.XBRLProcessorForPDF.selectedTaxonomyLight = TAX;
    Class.forName("in.gov.mca.gui.Starter");   // runs the tool's own start-up: taxonomy CAR2019, main window
    System.out.println("\nTAXONOMY " + in.gov.mca.gui.Starter.selectedTaxonomy + " / " + in.gov.mca.gui.Starter.complianceOrCostAuditReport);
    for (String f : a) {
      com.tcs.xbrl.LinkBaseModel m = in.gov.mca.gui.Starter.model;
      m.clearInstanceMaps();
      m.startProcessingInstance(f);
      in.gov.mca.business.BusinessValidator.clear();
      in.gov.mca.business.BusinessValidator.createDataModel();
      in.gov.mca.business.BusinessValidator.checkBusinessRules();
      System.out.println("\n=== " + f);
      List<?> errs = m.getErrors();
      int i = 0;
      for (Object e : errs) System.out.println((++i) + ") " + e);
      System.out.println("ERRORS: " + errs.size());
    }
    System.exit(0);
  }
}
